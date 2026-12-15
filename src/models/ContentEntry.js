import mongoose from 'mongoose';

/**
 * One game content entry stored in MongoDB (see content/ContentStore.js).
 * The files (content/base, src/data, mods) are copied here on startup; entries edited from
 * the admin panel are marked `edited` and win over the files from then on.
 */
const contentEntrySchema = new mongoose.Schema({
  collectionName: { type: String, required: true },
  entryId: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed },
  edited: { type: Boolean, default: false },
  deleted: { type: Boolean, default: false },
  updatedBy: { type: String, default: null }
}, { timestamps: true, minimize: false });

contentEntrySchema.index({ collectionName: 1, entryId: 1 }, { unique: true });

export default mongoose.models.ContentEntry || mongoose.model('ContentEntry', contentEntrySchema);
