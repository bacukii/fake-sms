function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

const DB_NAME = 'FakeSmsDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';

const DEFAULT_DATA = {
  id: 'main',
  contactNumber: '0812-0000-0000',
  draft: '',
  messages: [
    {
      id: makeId(),
      timestamp: 'Hari ini • 13:10',
      type: 'outgoing',
      text: 'Halo Budi Santoso, kami dari layanan pengiriman akan mengantar paket COD dengan nomor resi JY0000000000 ke alamat Anda di Jl. Contoh No. 123, Kota Contoh. Mohon konfirmasi apakah Anda memesan barang COD senilai Rp 50.000?\nTerima kasih'
    },
    {
      id: makeId(),
      timestamp: 'Hari ini • 14:36',
      type: 'incoming',
      text: 'Cancel'
    }
  ]
};

let state = structuredClone(DEFAULT_DATA);
let dbInstance = null;
let saveDebounceTimer = null;
let editingMessageId = null;
let editingMessageType = null;
let waitingWorker = null;
let swRegistration = null;
let isRefreshing = false;
let userRequestedUpdate = false;
let deferredInstallPrompt = null;

if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist();
}

function showUpdateBanner(worker) {
  waitingWorker = worker;
  const banner = document.getElementById('sw-update-banner');
  if (banner) banner.classList.remove('hidden');
}

if ('serviceWorker' in navigator) {
  // Pada kunjungan pertama belum ada controller; jangan reload saat clients.claim().
  const hadController = !!navigator.serviceWorker.controller;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      swRegistration = reg;
      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(newWorker);
          }
        });
      });
    }).catch(() => {
      // Abaikan jika registrasi SW gagal (mis. mode private)
    });
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || !userRequestedUpdate || isRefreshing) return;
    isRefreshing = true;
    window.location.reload();
  });

}

const btnSwReload = document.getElementById('btn-sw-reload');
if (btnSwReload) {
  btnSwReload.addEventListener('click', () => {
    userRequestedUpdate = true;
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });
}

// Pengalaman instal (Android/Chrome). iOS memakai Share > Add to Home Screen.
const btnInstallApp = document.getElementById('btn-install-app');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallApp) btnInstallApp.classList.remove('hidden');
});

if (btnInstallApp) {
  btnInstallApp.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch {
      // Abaikan
    }
    deferredInstallPrompt = null;
    btnInstallApp.classList.add('hidden');
  });
}

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (btnInstallApp) btnInstallApp.classList.add('hidden');
});

// Tampilkan petunjuk instal untuk pengguna iOS Safari (tidak mendukung beforeinstallprompt)
const iosInstallHint = document.getElementById('ios-install-hint');
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
if (iosInstallHint && isIos && !isStandalone) {
  iosInstallHint.classList.remove('hidden');
}

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

async function loadState() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get('main');
    req.onsuccess = () => {
      if (req.result) state = req.result;
      renderAll();
    };
    req.onerror = () => renderAll();
  } catch {
    renderAll();
  }
}

async function saveState() {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore(STORE_NAME).put(state);
    });
  } catch {
    // Abaikan jika mode private atau kuota penuh tidak mengizinkan penulisan IndexedDB
  }
}

function scheduleSaveState() {
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    saveState();
  }, 250);
}

// Simpan draft segera saat aplikasi disembunyikan agar tidak hilang
function flushPendingSave() {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
    saveState();
  }
}
// Gabungkan listener visibilitychange: simpan draf saat hidden & cek update SW saat visible
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    flushPendingSave();
  } else if (document.visibilityState === 'visible' && swRegistration) {
    swRegistration.update().catch(() => {});
  }
});
window.addEventListener('pagehide', flushPendingSave);

// Normalisasi nomor HP Indonesia (+62 896-5836-7250 -> 0896-5836-7250)
function formatIndonesianPhone(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/[a-zA-Z]/.test(trimmed)) return trimmed;

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;

  if (digits.startsWith('62')) {
    digits = '0' + digits.slice(2);
  }

  if (digits.startsWith('08') && digits.length >= 10) {
    const part1 = digits.slice(0, 4);
    const part2 = digits.slice(4, 8);
    const part3 = digits.slice(8);
    return `${part1}-${part2}-${part3}`;
  }

  return digits;
}

function clampClockValue(val, max) {
  let num = parseInt(val, 10);
  if (isNaN(num) || num < 0) num = 0;
  if (num > max) num = max;
  return String(num).padStart(2, '0');
}

// Format saat mengetik: hanya angka, titik dua muncul otomatis (1436 -> 14:36).
// Angka pertama > 2 dianggap jam satu digit (9 -> 09).
function formatClockTyping(raw) {
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length >= 1 && digits[0] > '2') digits = '0' + digits;
  digits = digits.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

// Rapikan jadi HH:MM (00-23 : 00-59). Kosong -> null.
function normalizeClock(raw) {
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  let hh;
  let mm;
  if (digits.length <= 2) {
    hh = digits;
    mm = '0';
  } else if (digits.length === 3) {
    hh = digits.slice(0, 1);
    mm = digits.slice(1);
  } else {
    hh = digits.slice(0, 2);
    mm = digits.slice(2, 4);
  }
  return `${clampClockValue(hh, 23)}:${clampClockValue(mm, 59)}`;
}

function getCurrentClock24() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function formatTime24(dayId, timeInputId) {
  const day = document.getElementById(dayId).value.trim();
  const timeInput = document.getElementById(timeInputId);
  // Kolom jam kosong = pakai jam sekarang
  const clock = normalizeClock(timeInput.value) || getCurrentClock24();
  timeInput.value = clock;

  return day ? `${day} • ${clock}` : clock;
}

function getCurrentTimestamp24() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `Hari ini • ${hh}:${mm}`;
}

function parseTimestampToInputs(ts, daySelectId, timeInputId) {
  const daySelect = document.getElementById(daySelectId);
  const timeInput = document.getElementById(timeInputId);

  if (!ts || !ts.trim()) {
    daySelect.value = '';
    timeInput.value = '';
    return;
  }

  const parts = ts.split('•').map((s) => s.trim());
  let clockPart = '';

  if (parts.length === 2) {
    const allowedDays = ['Hari ini', 'Kemarin', ''];
    daySelect.value = allowedDays.includes(parts[0]) ? parts[0] : 'Hari ini';
    clockPart = parts[1];
  } else {
    daySelect.value = '';
    clockPart = parts[0];
  }

  const timeMatch = clockPart.match(/^(\d{1,2}):(\d{1,2})$/);
  if (timeMatch) {
    timeInput.value = `${clampClockValue(timeMatch[1], 23)}:${clampClockValue(timeMatch[2], 59)}`;
  } else {
    timeInput.value = '';
  }
}

function resetEditMode() {
  editingMessageId = null;
  editingMessageType = null;
  document.getElementById('btn-add-outgoing').textContent = '+ Keluar';
  document.getElementById('btn-add-incoming').textContent = '+ Masuk';
  document.getElementById('btn-cancel-edit-out').classList.add('hidden');
  document.getElementById('btn-cancel-edit-in').classList.add('hidden');
}

function startEditMessage(msg) {
  resetEditMode();
  editingMessageId = msg.id;
  editingMessageType = msg.type;

  if (msg.type === 'outgoing') {
    document.getElementById('out-message-text').value = msg.text;
    parseTimestampToInputs(msg.timestamp, 'out-day-select', 'out-time');
    document.getElementById('btn-add-outgoing').textContent = 'Simpan Edit';
    document.getElementById('btn-cancel-edit-out').classList.remove('hidden');
    document.getElementById('out-message-text').focus();
  } else {
    document.getElementById('in-message-text').value = msg.text;
    parseTimestampToInputs(msg.timestamp, 'in-day-select', 'in-time');
    document.getElementById('btn-add-incoming').textContent = 'Simpan Edit';
    document.getElementById('btn-cancel-edit-in').classList.remove('hidden');
    document.getElementById('in-message-text').focus();
  }

  renderConversationListInModal();
}

function renderAll() {
  const formattedNumber = formatIndonesianPhone(state.contactNumber) || '0831-9921-3078';
  state.contactNumber = formattedNumber;

  document.getElementById('display-contact-number').textContent = formattedNumber;
  document.getElementById('details-contact-number').textContent = formattedNumber;
  document.getElementById('details-bottom-number').textContent = formattedNumber;
  const contactField = document.getElementById('edit-contact-input');
  if (document.activeElement !== contactField) contactField.value = formattedNumber;

  const input = document.getElementById('chat-input');
  input.value = state.draft || '';
  updateComposerButtons(input.value);

  const container = document.getElementById('message-container');
  container.innerHTML = '';

  state.messages.forEach((msg) => {
    if (msg.timestamp && msg.timestamp.trim() !== '') {
      const ts = document.createElement('div');
      ts.className = 'timestamp-divider';
      ts.textContent = msg.timestamp;
      container.appendChild(ts);
    }

    const row = document.createElement('div');
    row.className = `msg-row ${msg.type}`;

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = msg.text;

    row.appendChild(bubble);
    container.appendChild(row);
  });

  renderConversationListInModal();
  container.scrollTop = container.scrollHeight;
}

function renderConversationListInModal() {
  const list = document.getElementById('conversation-preview-list');
  list.innerHTML = '';

  if (state.messages.length === 0) {
    list.innerHTML = '<div class="conv-empty">Belum ada pesan. Isi kolom di bawah.</div>';
    return;
  }

  state.messages.forEach((msg) => {
    const item = document.createElement('div');
    item.className = `conv-item ${msg.type}${editingMessageId === msg.id ? ' is-editing' : ''}`;

    const info = document.createElement('div');
    info.className = 'conv-item-info';

    const meta = document.createElement('div');
    meta.className = 'conv-item-meta';
    const labelArah = msg.type === 'outgoing' ? 'Keluar (Saya)' : 'Masuk (Pelanggan)';
    meta.textContent = msg.timestamp ? `${labelArah} • ${msg.timestamp}` : labelArah;

    const txt = document.createElement('div');
    txt.className = 'conv-item-text';
    txt.textContent = msg.text;

    info.appendChild(meta);
    info.appendChild(txt);

    const actions = document.createElement('div');
    actions.className = 'conv-item-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-edit-item';
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEditMessage(msg));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-del-item';
    delBtn.type = 'button';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', () => {
      if (editingMessageId === msg.id) {
        if (msg.type === 'outgoing') document.getElementById('out-message-text').value = '';
        if (msg.type === 'incoming') document.getElementById('in-message-text').value = '';
        resetEditMode();
      }
      state.messages = state.messages.filter((m) => m.id !== msg.id);
      saveState();
      renderAll();
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    item.appendChild(info);
    item.appendChild(actions);
    list.appendChild(item);
  });
}

function updateComposerButtons(text) {
  const hasText = text.trim().length > 0;
  document.getElementById('btn-gallery').classList.toggle('hidden', hasText);
  document.getElementById('icon-mic').classList.toggle('hidden', hasText);
  document.getElementById('icon-send').classList.toggle('hidden', !hasText);
  document.getElementById('btn-send-or-mic').classList.toggle('send-mode', hasText);
}

const chatInput = document.getElementById('chat-input');
chatInput.addEventListener('input', (e) => {
  state.draft = e.target.value;
  updateComposerButtons(state.draft);
  scheduleSaveState();
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (chatInput.value.trim()) {
      document.getElementById('btn-send-or-mic').click();
    }
  }
});

document.getElementById('btn-send-or-mic').addEventListener('click', () => {
  const text = chatInput.value.trim();
  if (!text) return;
  state.messages.push({
    id: makeId(),
    timestamp: getCurrentTimestamp24(),
    type: 'outgoing',
    text
  });
  state.draft = '';
  chatInput.value = '';
  updateComposerButtons('');
  clearTimeout(saveDebounceTimer);
  saveState();
  renderAll();
});

// Auto-format langsung saat paste atau selesai ketik nomor telepon
const contactInput = document.getElementById('edit-contact-input');
// Nomor langsung disimpan ke state setiap berubah, supaya renderAll()
// (dipanggil saat menambah/mengubah/menghapus pesan) tidak mengembalikan
// kolom ke nomor lama.
function commitContactNumber(reformat) {
  const num = formatIndonesianPhone(contactInput.value);
  if (!num) return;
  state.contactNumber = num;
  if (reformat) contactInput.value = num;
  scheduleSaveState();
}

contactInput.addEventListener('input', () => commitContactNumber(false));
contactInput.addEventListener('paste', (e) => {
  e.preventDefault();
  const pasted = (e.clipboardData || window.clipboardData).getData('text');
  contactInput.value = formatIndonesianPhone(pasted);
  commitContactNumber(false);
});
contactInput.addEventListener('blur', () => commitContactNumber(true));

// Input jam tunggal (24 jam): ketik 1436 -> 14:36, titik dua otomatis
['out-time', 'in-time'].forEach((id) => {
  const el = document.getElementById(id);
  el.addEventListener('input', () => {
    el.value = formatClockTyping(el.value);
  });
  el.addEventListener('blur', () => {
    const clock = normalizeClock(el.value);
    if (clock) el.value = clock;
  });
  // Blok semua isi agar bisa langsung ditimpa. Dipanggil sinkron (bukan
  // setTimeout) supaya tidak menimpa angka pertama yang sudah diketik.
  el.addEventListener('focus', () => el.select());
  el.addEventListener('click', () => el.select());
});

// Navigasi ke Layar 2 (Detail Kontak)
function openDetails() {
  document.getElementById('chat-view').classList.remove('active');
  document.getElementById('details-view').classList.add('active');
  document.getElementById('btn-back-details').focus();
}

function closeDetails() {
  document.getElementById('details-view').classList.remove('active');
  document.getElementById('chat-view').classList.add('active');
  document.getElementById('header-contact-trigger').focus();
}

document.getElementById('header-contact-trigger').addEventListener('click', openDetails);
document.getElementById('btn-open-details').addEventListener('click', openDetails);
document.getElementById('btn-back-details').addEventListener('click', closeDetails);

// Modal Pengaturan Percakapan
const editorModal = document.getElementById('editor-modal');
const editorSheet = editorModal.querySelector('.modal-sheet');
const screenEls = document.querySelectorAll('.screen');
let lastFocusedBeforeModal = null;

function isEditorOpen() {
  return !editorModal.classList.contains('hidden');
}

function openEditorModal() {
  lastFocusedBeforeModal = document.activeElement;
  resetEditMode();
  renderConversationListInModal();
  editorModal.classList.remove('hidden');
  // inert: fokus keyboard dan pembaca layar tidak keluar dari dialog
  screenEls.forEach((el) => el.setAttribute('inert', ''));
  editorSheet.focus();
}

function hideEditorModal() {
  editorModal.classList.add('hidden');
  screenEls.forEach((el) => el.removeAttribute('inert'));
  if (lastFocusedBeforeModal && document.contains(lastFocusedBeforeModal)) {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}

function closeEditorAndSave() {
  const num = formatIndonesianPhone(contactInput.value);
  if (num) state.contactNumber = num;
  resetEditMode();
  saveState();
  renderAll();
  hideEditorModal();
}

document.getElementById('btn-toggle-editor').addEventListener('click', openEditorModal);
document.getElementById('btn-close-editor').addEventListener('click', closeEditorAndSave);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isEditorOpen()) {
    e.preventDefault();
    closeEditorAndSave();
  }
});

document.getElementById('btn-cancel-edit-out').addEventListener('click', () => {
  document.getElementById('out-message-text').value = '';
  resetEditMode();
  renderConversationListInModal();
});

document.getElementById('btn-cancel-edit-in').addEventListener('click', () => {
  document.getElementById('in-message-text').value = '';
  resetEditMode();
  renderConversationListInModal();
});

document.getElementById('btn-quick-cancel').addEventListener('click', () => {
  document.getElementById('in-message-text').value = 'Cancel';
});

document.getElementById('btn-add-outgoing').addEventListener('click', () => {
  const text = document.getElementById('out-message-text').value.trim();
  if (!text) return;
  const timestamp = formatTime24('out-day-select', 'out-time');

  if (editingMessageId && editingMessageType === 'outgoing') {
    const target = state.messages.find((m) => m.id === editingMessageId);
    if (target) {
      target.timestamp = timestamp;
      target.text = text;
    }
    resetEditMode();
  } else {
    state.messages.push({
      id: makeId(),
      timestamp,
      type: 'outgoing',
      text
    });
  }

  document.getElementById('out-message-text').value = '';
  saveState();
  renderAll();
});

document.getElementById('btn-add-incoming').addEventListener('click', () => {
  const text = document.getElementById('in-message-text').value.trim();
  if (!text) return;
  const timestamp = formatTime24('in-day-select', 'in-time');

  if (editingMessageId && editingMessageType === 'incoming') {
    const target = state.messages.find((m) => m.id === editingMessageId);
    if (target) {
      target.timestamp = timestamp;
      target.text = text;
    }
    resetEditMode();
  } else {
    state.messages.push({
      id: makeId(),
      timestamp,
      type: 'incoming',
      text
    });
  }

  document.getElementById('in-message-text').value = '';
  saveState();
  renderAll();
});

document.getElementById('btn-apply-pair').addEventListener('click', () => {
  const num = formatIndonesianPhone(contactInput.value);
  if (num) state.contactNumber = num;

  const outText = document.getElementById('out-message-text').value.trim();
  const inText = document.getElementById('in-message-text').value.trim();

  if (outText) {
    const outTs = formatTime24('out-day-select', 'out-time');
    if (editingMessageId && editingMessageType === 'outgoing') {
      const target = state.messages.find((m) => m.id === editingMessageId);
      if (target) {
        target.timestamp = outTs;
        target.text = outText;
      }
    } else {
      state.messages.push({
        id: makeId(),
        timestamp: outTs,
        type: 'outgoing',
        text: outText
      });
    }
    document.getElementById('out-message-text').value = '';
  }

  if (inText) {
    const inTs = formatTime24('in-day-select', 'in-time');
    if (editingMessageId && editingMessageType === 'incoming') {
      const target = state.messages.find((m) => m.id === editingMessageId);
      if (target) {
        target.timestamp = inTs;
        target.text = inText;
      }
    } else {
      state.messages.push({
        id: makeId(),
        timestamp: inTs,
        type: 'incoming',
        text: inText
      });
    }
    document.getElementById('in-message-text').value = '';
  }

  resetEditMode();
  saveState();
  renderAll();
  hideEditorModal();
});

document.getElementById('btn-clear-all').addEventListener('click', () => {
  state.messages = [];
  resetEditMode();
  saveState();
  renderAll();
});

document.getElementById('btn-reset-default').addEventListener('click', () => {
  state = structuredClone(DEFAULT_DATA);
  resetEditMode();
  saveState();
  renderAll();
  hideEditorModal();
});

loadState();
