"""Replace formula text boxes in a .pptx with native Office Math equations (OMML).

    python scripts/office-equations/inject_equations.py deck.pptx path/to/equations.json

A text box becomes an equation when its shape name is "eq:<key>" (pptxgenjs objectName) and <key> is in
equations.json; the OMML comes from equations.omml.json next to it (written by build-omml.ps1 with
Microsoft Word). Each box is written the way PowerPoint stores equations itself:

    <mc:AlternateContent>
      <mc:Choice Requires="a14">  shape whose paragraphs hold <a14:m><m:oMathPara>…</m:oMathPara></a14:m>
      <mc:Fallback>               the original text box (plain Unicode text, for viewers without Office Math)

Font size, bold and colour of the original box carry over to the equation; Word's run properties
(w:rPr) are converted to DrawingML run properties (a:rPr), as PowerPoint expects. The deck is rewritten
in place.
"""
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
MATH_FONT = '<a:latin typeface="Cambria Math" panose="02040503050406030204" pitchFamily="18" charset="0"/>' \
            '<a:cs typeface="Cambria Math" panose="02040503050406030204" pitchFamily="18" charset="0"/>'


def run_props(style, italic=False, font=MATH_FONT):
    attrs = f'lang="en-US" sz="{style["sz"]}"' + (' b="1"' if style["b"] else "") + (' i="1"' if italic else "")
    return f'<a:rPr {attrs}>{style["fill"]}{font}</a:rPr>'


def to_drawingml(omml, style):
    """Word OMML -> PowerPoint OMML: every w:rPr becomes an a:rPr with the box's size, colour and math font."""
    def repl(m):
        return run_props(style, italic="<w:i/>" in m.group(0))
    out = re.sub(r"<w:rPr>.*?</w:rPr>|<w:rPr/>", repl, omml, flags=re.S)
    out = re.sub(r"<m:r>(?!<m:rPr>|<a:rPr)", "<m:r>" + run_props(style), out)          # runs without properties
    out = re.sub(r"(<m:r><m:rPr>.*?</m:rPr>)(?!<a:rPr)", lambda m: m.group(1) + run_props(style), out, flags=re.S)
    assert "<w:" not in out, "unconverted Word markup left in OMML"
    return out


def box_style(sp):
    rpr = re.search(r"<a:rPr\b([^>]*)>(.*?)</a:rPr>|<a:rPr\b([^>]*)/>", sp, re.S)
    attrs = (rpr.group(1) or rpr.group(3) or "") if rpr else ""
    inner = (rpr.group(2) or "") if rpr else ""
    sz = re.search(r'sz="(\d+)"', attrs)
    fill = re.search(r"<a:solidFill>.*?</a:solidFill>", inner, re.S)
    ppr = re.search(r"<a:pPr\b[^>]*/>|<a:pPr\b[^>]*>.*?</a:pPr>", sp, re.S)
    algn = re.search(r'algn="(\w+)"', ppr.group(0)) if ppr else None
    return {"sz": sz.group(1) if sz else "1800", "b": 'b="1"' in attrs, "fill": fill.group(0) if fill else "",
            "ppr": ppr.group(0) if ppr else "", "jc": {"ctr": "center", "r": "right"}.get(algn.group(1) if algn else "", "left")}


def equation_sp(sp, spec, omml, style):
    paras = []
    for line in spec["lines"]:
        if "math" in line:
            body = to_drawingml(omml[line["math"]], style)
            paras.append(f'<a:p>{style["ppr"]}<a14:m><m:oMathPara xmlns:m="{M_NS}"><m:oMathParaPr><m:jc m:val="{style["jc"]}"/>'
                         f'</m:oMathParaPr>{body}</m:oMathPara></a14:m><a:endParaRPr lang="en-US" sz="{style["sz"]}"/></a:p>')
        else:
            font = f'<a:latin typeface="{line["font"]}"/>' if line.get("font") else ""
            paras.append(f'<a:p>{style["ppr"]}<a:r>{run_props(style, font=font)}<a:t>{escape(line["text"])}</a:t></a:r></a:p>')
    head, rest = sp.split("<p:txBody>", 1)
    body_pr = re.match(r"\s*(<a:bodyPr\b.*?(?:/>|</a:bodyPr>))\s*(<a:lstStyle/>|<a:lstStyle>.*?</a:lstStyle>)?", rest, re.S)
    tx = "<p:txBody>" + body_pr.group(1) + (body_pr.group(2) or "<a:lstStyle/>") + "".join(paras) + "</p:txBody>"
    return head + tx + rest.split("</p:txBody>", 1)[1]


def main(deck, spec_path):
    spec_path = Path(spec_path)
    specs = json.loads(spec_path.read_text(encoding="utf-8"))
    omml = json.loads((spec_path.parent / "equations.omml.json").read_text(encoding="utf-8-sig"))
    missing = [l["math"] for s in specs.values() for l in s["lines"] if "math" in l and l["math"] not in omml]
    if missing:
        sys.exit(f"{len(missing)} formula(s) not converted yet - run build-omml.ps1 first: {missing[:3]}")
    deck = Path(deck)
    zin = zipfile.ZipFile(deck)
    items = [(i, zin.read(i.filename)) for i in zin.infolist()]
    zin.close()
    done, unknown = [], []
    out = []
    for info, data in items:
        if re.match(r"ppt/slides/slide\d+\.xml$", info.filename):
            xml = data.decode("utf-8")
            def repl(m):
                sp = m.group(0)
                key = re.search(r'<p:cNvPr id="\d+" name="eq:([^"]+)"', sp)
                if not key:
                    return sp
                k = key.group(1)
                if k not in specs:
                    unknown.append(k)
                    return sp
                style = box_style(sp)
                choice = equation_sp(sp, specs[k], omml, style).replace(f'name="eq:{k}"', f'name="Equation {k}"', 1)
                fallback = sp.replace(f'name="eq:{k}"', f'name="Equation {k}"', 1)
                done.append(k)
                return ('<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
                        '<mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">'
                        f"{choice}</mc:Choice><mc:Fallback>{fallback}</mc:Fallback></mc:AlternateContent>")
            data = re.sub(r"<p:sp>.*?</p:sp>", repl, xml, flags=re.S).encode("utf-8")
        out.append((info, data))
    with zipfile.ZipFile(deck, "w", zipfile.ZIP_DEFLATED) as z:
        for info, data in out:
            z.writestr(info, data)
    unused = sorted(set(specs) - set(done))
    print(f"{deck.name}: {len(done)} equation(s) injected" + (f"; unknown keys {unknown}" if unknown else "")
          + (f"; spec keys not found in the deck: {unused}" if unused else ""))
    if unknown or unused:
        sys.exit(1)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
