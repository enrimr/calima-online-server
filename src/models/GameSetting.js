import mongoose from 'mongoose';

/**
 * Game settings stored in MongoDB, one document per key (e.g. 'balance': config/balanceConfig.js).
 * The DB is the master copy: the server seeds it from the code only when the document is missing.
 */
const gameSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  data: { type: mongoose.Schema.Types.Mixed }
}, { timestamps: true, minimize: false });

export default mongoose.models.GameSetting || mongoose.model('GameSetting', gameSettingSchema);
