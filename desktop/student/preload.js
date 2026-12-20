const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('edwardsDesktop', {
  isDesktopApp: true,
  appVariant: 'student',
  platform: process.platform,
});
