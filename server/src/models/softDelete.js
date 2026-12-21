// Soft delete: "deleting" sets deletedAt (and who did it) instead of removing the document. The plugin
// hides such documents from every find / findOne / countDocuments / distinct / aggregate, so standard
// views never see them. The Trash (services/trash.js) reads them with `.setOptions({ withDeleted: true })`
// (aggregate: `.option({ withDeleted: true })`), restores them, or removes them for good.
// A query that names deletedAt itself (e.g. { deletedAt: { $ne: null } }) is left as it is.
// Updates are not filtered: nothing updates a deleted document except restore and purge.
import { Schema } from './_common.js';

const READS = ['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'findOneAndDelete'];

export function softDelete(schema, { index = true } = {}) {
  schema.add({
    deletedAt: { type: Date, default: null, ...(index ? { index: true } : {}) },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    deletedNote: { type: String, default: undefined }, // e.g. what the delete affected
  });
  function hide() {
    if (this.getOptions().withDeleted) return;
    if (Object.prototype.hasOwnProperty.call(this.getFilter(), 'deletedAt')) return;
    this.where({ deletedAt: null }); // null matches a missing field as well (documents from before soft delete)
  }
  for (const op of READS) schema.pre(op, hide);
  schema.pre('aggregate', function hideInAggregate() {
    if (this.options?.withDeleted) return;
    const first = this.pipeline()[0];
    if (first && (first.$geoNear || first.$search || first.$vectorSearch)) return;
    if (first?.$match && Object.prototype.hasOwnProperty.call(first.$match, 'deletedAt')) return;
    this.pipeline().unshift({ $match: { deletedAt: null } });
  });
}

export const WITH_DELETED = { withDeleted: true };
