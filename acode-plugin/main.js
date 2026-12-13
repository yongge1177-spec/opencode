(function () {
  if (!window.acode) return;

  var ID = 'com.horus.acode';
  var DEFAULT_SERVER = 'https://horus-1.ai.studio/';
  var TEXT_FILE = /\.(html?|css|s[ac]ss|less|[cm]?[jt]sx?|json|md|txt|py|php|java|kt|c|h|cpp|cs|go|rs|rb|sh|sql|xml|svg|ya?ml|toml|vue|svelte|dart|lua)$/i;
  var SKIP_DIRS = /^(node_modules|dist|build)$/;
  var MAX_FILES = 100;
  var MAX_SIZE = 500000;
  var frame = null;
  var requestId = 0;
  var waiting = {};

  function server() {
    return localStorage.getItem('horus-server') || DEFAULT_SERVER;
  }
  var COMMAND = 'horus:open';
  var SIDEBAR = 'horus-sidebar';
  var page = null;
  var root = null;

  function toast(text) {
    if (window.toast) window.toast(text, 2500);
    else window.alert(text);
  }

  // ---- percakapan dengan web Horus di dalam iframe ----
  function onMessage(event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== new URL(server()).origin) return;
    var msg = event.data;
    if (!msg || msg.horus !== 'web' || !waiting[msg.id]) return;
    waiting[msg.id](msg);
    delete waiting[msg.id];
  }

  function ask(type, files) {
    return new Promise(function (resolve, reject) {
      var id = ++requestId;
      var timer = setTimeout(function () {
        delete waiting[id];
        reject(new Error('Horus tidak menjawab. Pastikan server sudah versi terbaru, lalu Muat ulang.'));
      }, 120000);
      waiting[id] = function (msg) {
        clearTimeout(timer);
        if (msg.ok) resolve(msg);
        else reject(new Error(msg.error));
      };
      frame.contentWindow.postMessage({ horus: 'acode', id: id, type: type, files: files }, new URL(server()).origin);
    });
  }

  // ---- file di Acode ----
  function fsAt(url) {
    return acode.require('fsOperation')(url);
  }

  function projectRoot() {
    var folders = window.addedFolder;
    return folders && folders.length ? folders[0].url : null;
  }

  // Daftar file teks di folder project: [{ path, url }]
  async function listProject(url, prefix, out) {
    var entries = await (await fsAt(url)).lsDir();
    for (var i = 0; i < entries.length && out.length < 2000; i++) {
      var e = entries[i];
      if (e.name.charAt(0) === '.') continue;
      if (e.isDirectory) {
        if (!SKIP_DIRS.test(e.name)) await listProject(e.url, prefix + e.name + '/', out);
      } else if (TEXT_FILE.test(e.name)) {
        out.push({ path: prefix + e.name, url: e.url });
      }
    }
    return out;
  }

  async function readText(url) {
    return String(await (await fsAt(url)).readFile('utf-8'));
  }

  async function sendActiveFile() {
    var active = window.editorManager && window.editorManager.activeFile;
    var session = active && active.session;
    if (!session) throw new Error('Buka dulu file yang mau dikirim.');
    var content = typeof session.getValue === 'function' ? session.getValue() : String(session.doc);
    var name = active.filename || 'file.txt';
    if (projectRoot()) {
      var found = (await listProject(projectRoot(), '', [])).filter(function (f) { return f.url === active.uri; })[0];
      if (found) name = found.path;
    }
    if (content.length > MAX_SIZE) throw new Error('File terlalu besar (maks 500 KB).');
    toast('Mengirim... pertama kali bisa sekitar 1 menit.');
    await ask('push', [{ path: name, content: content }]);
    toast(name + ' terkirim. Sekarang minta Horus di chat.');
  }

  async function sendFolder() {
    if (!projectRoot()) throw new Error('Buka dulu folder project di Acode.');
    var list = (await listProject(projectRoot(), '', [])).slice(0, MAX_FILES);
    var files = [];
    var total = 0;
    for (var i = 0; i < list.length; i++) {
      var content = await readText(list[i].url);
      if (content.length > MAX_SIZE || total + content.length > 2500000) continue;
      total += content.length;
      files.push({ path: list[i].path, content: content });
    }
    if (!files.length) throw new Error('Tidak ada file teks di folder itu.');
    toast('Mengirim... pertama kali bisa sekitar 1 menit.');
    var res = await ask('push', files);
    toast(res.count + ' file terkirim ke Horus.');
  }

  // Tulis satu file ke folder project, buat subfolder bila perlu
  async function writeProjectFile(path, content) {
    var parts = path.split('/');
    var dir = projectRoot();
    for (var i = 0; i < parts.length; i++) {
      var folder = await fsAt(dir);
      var found = (await folder.lsDir()).filter(function (e) { return e.name === parts[i]; })[0];
      if (i === parts.length - 1) {
        if (found) await (await fsAt(found.url)).writeFile(content);
        else await folder.createFile(parts[i], content);
      } else {
        dir = found ? found.url : await folder.createDirectory(parts[i]);
      }
    }
  }

  function safePath(path) {
    return typeof path === 'string' && path.split('/').every(function (p) { return p && p !== '..' && p.charAt(0) !== '.'; });
  }

  async function pullChanges() {
    if (!projectRoot()) throw new Error('Buka dulu folder project di Acode.');
    var remote = (await ask('pull')).files.filter(function (f) { return safePath(f.path); });
    var local = {};
    (await listProject(projectRoot(), '', [])).forEach(function (f) { local[f.path] = f.url; });
    var changes = [];
    for (var i = 0; i < remote.length; i++) {
      var url = local[remote[i].path];
      if (url && (await readText(url)) === remote[i].content) continue;
      changes.push({ path: remote[i].path, content: remote[i].content, isNew: !url });
    }
    if (!changes.length) return toast('Tidak ada perubahan.');
    confirmChanges(changes);
  }

  // Tidak ada yang ditulis sebelum pengguna menekan Terapkan
  function confirmChanges(changes) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;gap:8px;padding:12px;background:#18181b;color:#fff';
    var title = document.createElement('b');
    title.textContent = changes.length + ' file akan diubah';
    var list = document.createElement('div');
    list.style.cssText = 'flex:1;overflow:auto;font-size:13px';
    changes.forEach(function (c) {
      var row = document.createElement('div');
      row.style.cssText = 'padding:6px 0;border-bottom:1px solid #3f3f46;word-break:break-all';
      row.textContent = (c.isNew ? 'BARU  ' : 'UBAH  ') + c.path;
      list.appendChild(row);
    });
    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px';
    actions.appendChild(button('Batal', function () { overlay.remove(); }));
    actions.appendChild(button('Terapkan', run(async function () {
      overlay.remove();
      for (var i = 0; i < changes.length; i++) await writeProjectFile(changes[i].path, changes[i].content);
      toast(changes.length + ' file disimpan. Buka ulang tab filenya.');
    })));
    overlay.appendChild(title);
    overlay.appendChild(list);
    overlay.appendChild(actions);
    root.appendChild(overlay);
  }

  function run(task) {
    return function () {
      task().catch(function (err) { toast(err.message || 'Gagal'); });
    };
  }

  function changeServer() {
    var next = window.prompt('Alamat server Horus (https://...)', server());
    if (!next) return;
    if (!/^https:\/\/[^ ]+$/.test(next.trim())) return toast('Alamat harus diawali https://');
    localStorage.setItem('horus-server', next.trim());
    frame.src = server();
  }

  function button(label, onClick) {
    var el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.style.cssText = 'flex:1 0 30%;min-height:36px;margin:0;border:0;border-radius:20px;background:#27272a;color:#fff;font-size:13px';
    el.onclick = onClick;
    return el;
  }

  // Dibuat sekali supaya chat tidak dimuat ulang tiap kali panel dibuka
  function build() {
    if (root) return root;
    root = document.createElement('div');
    root.style.cssText = 'position:relative;display:flex;flex-direction:column;height:100%;width:100%;background:#fff';
    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:8px;background:#18181b';
    frame = document.createElement('iframe');
    frame.src = server();
    frame.allow = 'clipboard-read; clipboard-write; fullscreen';
    frame.style.cssText = 'flex:1;width:100%;border:0';
    bar.appendChild(button('Kirim file', run(sendActiveFile)));
    bar.appendChild(button('Kirim folder', run(sendFolder)));
    bar.appendChild(button('Ambil hasil', run(pullChanges)));
    bar.appendChild(button('Muat ulang', function () { frame.src = server(); }));
    bar.appendChild(button('Server', changeServer));
    window.addEventListener('message', onMessage);
    root.appendChild(bar);
    root.appendChild(frame);
    return root;
  }

  function open() {
    var el = build();
    if (el.parentNode !== page) page.appendChild(el);
    page.show();
  }

  acode.setPluginInit(ID, function (baseUrl, $page) {
    page = $page;
    if (page.settitle) page.settitle('Horus');
    var base = baseUrl.charAt(baseUrl.length - 1) === '/' ? baseUrl : baseUrl + '/';

    acode.require('commands').addCommand({ name: COMMAND, description: 'Buka Horus', exec: open });

    // Ikon di panel samping: ketuk untuk membuka halaman Horus layar penuh
    try {
      acode.addIcon('horus-icon', base + 'icon.png');
      var sidebar = acode.require('sidebarApps');
      sidebar.add('horus-icon', SIDEBAR, 'Horus', function (container) {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;padding:12px';
        wrap.appendChild(button('Buka Horus', open));
        container.appendChild(wrap);
      });
    } catch (e) {
      console.warn('[Horus] panel samping tidak tersedia', e);
    }
  });

  acode.setPluginUnmount(ID, function () {
    acode.require('commands').removeCommand(COMMAND);
    try { acode.require('sidebarApps').remove(SIDEBAR); } catch (e) { /* belum terpasang */ }
    window.removeEventListener('message', onMessage);
    if (root) root.remove();
    root = null;
    frame = null;
  });
})();
