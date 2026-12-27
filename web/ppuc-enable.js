// PPUC is on in VPX's web page (tools/build.sh stage adds this script to it).
//
// VPX leaves a plugin from outside its tree off until the settings switch it on. On the web
// nobody installs anything, and a table's .ini need not know about it: without this, a table with a
// PPUC game starts without its game. So before VPX starts, "Enable = 1" goes under [Plugin.PPUC] in
// VPinballX.ini, unless the setting has a value there. Enable = 0 stays 0, and a table's own .ini
// still goes before VPinballX.ini.
//
// It works through functions of VPX's page (apps/web/shell.html): startPlayer(), settingsPath(),
// mkdirs() and Module.FS. When one is missing it leaves the page alone and says so in the console.
'use strict';
(() => {
   if (typeof startPlayer !== 'function' || typeof settingsPath !== 'function' || typeof mkdirs !== 'function') {
      console.error('PPUC: this VPX page has no startPlayer(), settingsPath() or mkdirs(); the PPUC plugin may be off');
      return;
   }

   // The .ini with the plugin on, or the same text when the setting has a value.
   function enabled(ini) {
      const lines = ini.split('\n');
      const section = lines.findIndex(l => /^\s*\[plugin\.ppuc\]\s*$/i.test(l));
      if (section < 0)
         return ini + (ini === '' || ini.endsWith('\n') ? '' : '\n') + '\n[Plugin.PPUC]\nEnable = 1\n';
      for (let i = section + 1; i < lines.length && !/^\s*\[/.test(lines[i]); i++) {
         const setting = lines[i].match(/^\s*enable\s*=\s*(.*?)\s*$/i);
         if (setting) {
            if (setting[1] !== '')
               return ini;
            lines[i] = 'Enable = 1';
            return lines.join('\n');
         }
      }
      lines.splice(section + 1, 0, 'Enable = 1');
      return lines.join('\n');
   }

   const vpxStartPlayer = startPlayer;
   window.startPlayer = function (...args) {
      try {
         const path = settingsPath();
         const ini = Module.FS.analyzePath(path).exists ? Module.FS.readFile(path, { encoding: 'utf8' }) : '';
         const text = enabled(ini);
         if (text !== ini) {
            mkdirs(path.substring(0, path.lastIndexOf('/')));
            Module.FS.writeFile(path, text);
         }
      } catch (e) {
         console.error('PPUC: the plugin could not be switched on:', e);
      }
      return vpxStartPlayer(...args);
   };

   // For tests.
   window.ppucEnabled = enabled;
})();
