import { Typography } from 'antd';
import { PageTitle } from '../components/common.jsx';
import RunSlots from '../components/RunSlots.jsx';
import { useI18n } from '../i18n.jsx';

/** Run queue: the running evaluations (run slots) and the ones waiting; administrators set the number and the order. */
export default function RunQueue() {
  const { t } = useI18n();
  return (
    <>
      <PageTitle title={t('Run queue')} sub={t('What runs now, what waits, and in which order it starts')} />
      <RunSlots />
      <Typography.Paragraph type="secondary" style={{ marginTop: 12, fontSize: 13 }}>
        {t('An evaluation is a main.py process of eval_project. It keeps running when the dashboard server stops or crashes; a restarted server checks every evaluation that was running, follows the ones whose process is still alive and settles the ones that ended meanwhile (from their log and job.json). "Check status" does the same for one evaluation at any time.')}
      </Typography.Paragraph>
    </>
  );
}
