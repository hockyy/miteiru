// Shared by the helper build, Tauri and MSIX. A previous build may have left a
// model or native inference DLLs in the source directory. Never stage those.
module.exports = [
  ...['exe', 'dll', 'deps.json', 'runtimeconfig.json'].map(ext => `MiteiruLiveCaptionsBridge.${ext}`),
  'NAudio.Core.dll', 'NAudio.Wasapi.dll', 'licenses/NAudio.txt',
];
