// PPUC rules from a project folder, in VPX's web page (tools/build.sh stage adds this script to it).
//
// A table folder holds its PPUC game in ppuc/<game>/, with the rules in ppuc/<game>/rules/. Someone
// who works on the rules has them in a config tool project instead (project/rules/, a git
// checkout), without the table's media, and the table without the newest rules. With a project
// folder chosen here, the rules of its variant take the place of the table's, in the browser's
// memory only: neither folder is changed by this script. While the page is open the project folder is
// watched, so a rule saved in an editor is there at the table's next start.
//
// It works through functions of VPX's page (apps/web/shell.html): importFiles(), setStatus(),
// mkdirs() and Module.FS. When one is missing it leaves the page alone and says so in the console.
'use strict';
(() => {
   const WATCH_MS = 2000;
   const log = (text) => console.log('PPUC rules: ' + text);

   if (typeof importFiles !== 'function' || typeof setStatus !== 'function' || typeof mkdirs !== 'function') {
      console.error('PPUC rules: this VPX page has no importFiles(), setStatus() or mkdirs()');
      return;
   }

   // --- The project -------------------------------------------------------------------------

   // The names the config tool gives (config-tool-qt core/runtime/RuntimePart.cpp, slug() and
   // ruleFileName(); core/project/VariantExport.cpp, variantGameName()).
   const ruleSlug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rule';
   const folderSlug = (text) => text.toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-|-$/g, '');
   const ruleFile = (fields) => fields.file || String(Number(fields.weight) || 0).padStart(4, '0') + '-' + ruleSlug(fields.title || '') + '.lua';

   function variantFolder(fields, machine) {
      const game = (fields.ini && fields.ini.Game) || {};
      const own = fields.title || (game.Engine === 'script' ? 'custom' : game.Rom || '');
      return folderSlug(own) || folderSlug(machine) || 'game';
   }

   // A file name from the project becomes a path: only a plain name.
   const plainName = (name) => /^[^/\\]+\.lua$/.test(name) && !name.startsWith('.');

   // `source` reads a project: list(folder) gives {name: File} of project/<folder>/. A file is read
   // again only when its time or size changed.
   async function readProject(source) {
      const before = source.read || new Map();
      const now = new Map();
      const text = async (file) => {
         const known = before.get(file.name);
         const entry = known && known.time === file.lastModified && known.size === file.size
            ? known : { time: file.lastModified, size: file.size, text: await file.text() };
         now.set(file.name, entry);
         return entry.text;
      };
      const json = async (files, name) => {
         try {
            return JSON.parse(await text(files[name]));
         } catch (e) {
            throw new Error(`${name}: ${e.message}`);
         }
      };
      const components = async (files) => Promise.all(Object.keys(files)
         .filter(name => name.endsWith('.json') && !name.endsWith('.blockly.json'))
         .map(name => json(files, name)));
      const [root, variantFiles, ruleFiles] = await Promise.all([source.list(''), source.list('variants'), source.list('rules')]);
      if (!root['game.json'])
         throw new Error('no config tool project: project/game.json is missing');
      const machine = (await json(root, 'game.json')).fields.title || '';
      const variants = (await components(variantFiles)).map(v => ({ id: v.id, title: v.fields.title || '', folder: variantFolder(v.fields, machine) }));
      const rules = [];
      for (const { id, fields } of await components(ruleFiles)) {
         const lua = ruleFiles[id + '.lua'];
         if (fields.enabled === false || !lua)
            continue;
         const name = ruleFile(fields);
         if (!plainName(name)) {
            console.error(`PPUC rules: ${name} is no file name for a rule`);
            continue;
         }
         rules.push({ name, variants: fields.variants || [], text: await text(lua) });
      }
      source.read = now;
      return { machine, variants, rules };
   }

   // The rules of the variant whose game folder has this name: Map of file name to text, or null.
   function rulesFor(project, folder) {
      const variant = project.variants.find(v => v.folder === folder);
      if (!variant)
         return null;
      const out = new Map();
      for (const rule of project.rules)
         if (rule.text && (rule.variants.length === 0 || rule.variants.includes(variant.id)) && !out.has(rule.name))
            out.set(rule.name, rule.text);
      return out;
   }

   // --- Where a project comes from ----------------------------------------------------------

   // A folder of the computer (Chrome, Edge). `root` is the project folder or the one it is in.
   async function folderSource(root) {
      const open = async (dir, name) => {
         try {
            return await dir.getDirectoryHandle(name);
         } catch {
            return null;
         }
      };
      let project = await open(root, 'project');
      if (!project)
         for await (const child of root.values())
            if (child.kind === 'directory' && !child.name.startsWith('.') && (project = await open(child, 'project')))
               break;
      if (!project)
         throw new Error('no config tool project in ' + root.name);
      return {
         name: root.name,
         watch: true,
         list: async (folder) => {
            const dir = folder ? await open(project, folder) : project;
            const files = {};
            if (dir)
               for await (const child of dir.values())
                  if (child.kind === 'file' && /\.(json|lua)$/.test(child.name))
                     files[child.name] = await child.getFile();
            return files;
         },
      };
   }

   // The files of a folder input (Firefox, Safari): as they were when it was chosen.
   function filesSource(list) {
      const files = Array.from(list);
      const game = files.find(f => /(^|\/)project\/game\.json$/.test(f.webkitRelativePath));
      if (!game)
         throw new Error('no config tool project in this folder');
      const base = game.webkitRelativePath.replace(/game\.json$/, '');
      return {
         name: base.split('/')[0],
         watch: false,
         list: async (folder) => {
            const prefix = base + (folder ? folder + '/' : '');
            const out = {};
            for (const f of files)
               if (f.webkitRelativePath.startsWith(prefix) && !f.webkitRelativePath.substring(prefix.length).includes('/'))
                  out[f.name] = f;
            return out;
         },
      };
   }

   // --- Into the table ----------------------------------------------------------------------

   const encoder = new TextEncoder();
   let source = null;
   // The game folders whose rules are the project's: path of rules/ to what is in it now.
   const placed = new Map();

   function overlay(entries, project) {
      const roots = new Map();
      for (const { path } of entries) {
         const match = path.match(/^(.*\/)?ppuc\/([^/]+)\/(game\.yaml|ppuc\.ini|io-boards\.yaml)$/);
         if (match)
            roots.set(`${match[1] || ''}ppuc/${match[2]}/rules/`, match[2]);
      }
      const used = [];
      for (const [rules, folder] of roots) {
         const files = rulesFor(project, folder);
         if (!files)
            continue;
         entries = entries.filter(({ path }) => !(path.startsWith(rules) && path.endsWith('.lua')));
         for (const [name, text] of files)
            entries.push({ path: rules + name, file: { arrayBuffer: async () => encoder.encode(text).buffer } });
         placed.set('/tables/' + rules, { folder, files });
         used.push(`${folder}: ${files.size} rules`);
      }
      return { entries, used };
   }

   const vpxImportFiles = importFiles;
   window.importFiles = async function (entries, ...rest) {
      if (source) {
         try {
            const result = overlay(entries, await readProject(source));
            if (result.used.length === 0) {
               setStatus(`No table here has a PPUC game of the project ${source.name}`);
               log('no game folder ppuc/<variant>/ matches the project');
               return undefined;
            }
            entries = result.entries;
            log(`from ${source.name}, ${result.used.join(', ')}`);
            if (source.watch)
               setTimeout(watch, WATCH_MS);
         } catch (e) {
            console.error('PPUC rules:', e);
            setStatus('The project cannot be read: ' + e.message);
            return undefined;
         }
      }
      return vpxImportFiles(entries, ...rest);
   };

   // Written as if long ago: VPX's page saves files newer than the import into the table folder.
   function write(path, text) {
      Module.FS.writeFile(path, encoder.encode(text));
      Module.FS.utime(path, 1000, 1000);
   }

   async function watch() {
      try {
         const project = await readProject(source);
         const changed = [];
         for (const [rules, state] of placed) {
            const files = rulesFor(project, state.folder);
            if (!files || !Module.FS.analyzePath(rules).exists)
               continue;
            for (const [name, text] of files)
               if (state.files.get(name) !== text) {
                  write(rules + name, text);
                  changed.push(name);
               }
            for (const name of state.files.keys())
               if (!files.has(name)) {
                  if (Module.FS.analyzePath(rules + name).exists)
                     Module.FS.unlink(rules + name);
                  changed.push(name + ' (removed)');
               }
            state.files = files;
         }
         if (changed.length > 0) {
            log(`changed, for the next start of the table: ${changed.join(', ')}`);
            window.dispatchEvent(new CustomEvent('ppucruleschanged', { detail: changed }));
         }
      } catch (e) {
         // A file half written by an editor or by git: the next look finds it whole.
         console.warn('PPUC rules:', e.message);
      }
      setTimeout(watch, WATCH_MS);
   }

   // --- The page ----------------------------------------------------------------------------

   const button = document.createElement('button');
   button.id = 'ppucProject';
   button.textContent = 'PPUC rules from a project…';
   button.title = 'Choose the folder of a config tool project (a git checkout). Its rules replace those in the table opened next, in the browser only.';
   const input = document.createElement('input');
   input.type = 'file';
   input.webkitdirectory = true;
   input.hidden = true;
   const place = document.getElementById('links') || document.getElementById('drop');
   place.append(button, input);
   if (!document.getElementById('links'))
      button.style.cssText = 'background: var(--surface-high); color: var(--text)';

   async function use(next) {
      const project = await readProject(next);
      source = next;
      again.remove();
      const gameName = project.machine || next.name;
      button.textContent = `PPUC rules: ${gameName}`;
      setStatus(`Rules from ${next.name} (${project.variants.map(v => v.title || v.folder).join(', ')}). Now open the table.`);
      log(`project ${gameName}, variants ${project.variants.map(v => v.folder).join(', ')}, ${project.rules.length} rules`);
   }
   const failed = (e) => {
      if (e.name === 'AbortError')
         return;
      console.error('PPUC rules:', e);
      setStatus(e.message);
   };
   button.onclick = async () => {
      if (!window.showDirectoryPicker) {
         input.click();
         return;
      }
      try {
         const handle = await showDirectoryPicker({ id: 'ppuc-project', mode: 'read' });
         await use(await folderSource(handle));
         remember(handle);
      } catch (e) {
         failed(e);
      }
   };
   input.onchange = async () => {
      try {
         await use(filesSource(input.files));
      } catch (e) {
         failed(e);
      }
   };

   // The page loads again after a table is left. The folder chosen last is remembered in the
   // browser, so that playing on takes one click (the browser asks before it is read again).
   const store = (mode, act) => new Promise((resolve, reject) => {
      const open = indexedDB.open('ppuc-rules', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('folder');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
         const request = act(open.result.transaction('folder', mode).objectStore('folder'));
         request.onsuccess = () => resolve(request.result);
         request.onerror = () => reject(request.error);
      };
   });
   const remember = (handle) => store('readwrite', s => s.put(handle, 'last'))
      .catch(e => console.warn('PPUC rules: the folder is not remembered:', e.message));
   const again = document.createElement('button');
   again.id = 'ppucAgain';
   again.style.cssText = button.style.cssText;
   async function offerAgain() {
      const handle = await store('readonly', s => s.get('last'));
      if (!handle || source)
         return;
      again.textContent = `PPUC rules again: ${handle.name}`;
      again.title = 'Take the rules from the project folder chosen last.';
      again.onclick = async () => {
         try {
            if (await handle.requestPermission({ mode: 'read' }) !== 'granted')
               return;
            await use(await folderSource(handle));
         } catch (e) {
            failed(e);
         }
      };
      button.before(again);
   }
   offerAgain().catch(e => console.warn('PPUC rules:', e.message));

   // For tests, and for other sources of a project.
   window.ppucRules = { use, folderSource, readProject, rulesFor };
})();
