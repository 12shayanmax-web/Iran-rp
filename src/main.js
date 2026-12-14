import './style.css';

const modal = document.querySelector('#modal');
const modalTitle = document.querySelector('#modal-title');
const modalContent = document.querySelector('#modal-content');
const toast = document.querySelector('#toast');
let toastTimer;

function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function openModal(title, content) {
  modalTitle.textContent = title;
  modalContent.replaceChildren(content);
  modal.hidden = false;
  modal.querySelector('.modal-close').focus();
}

function closeModal() {
  modal.hidden = true;
}

document.querySelector('.modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', event => {
  if (event.target === modal) closeModal();
});
addEventListener('keydown', event => {
  if (event.key === 'Escape') closeModal();
  if (event.key === 'Enter' && modal.hidden) {
    document.querySelector('[data-action="play"]').click();
  }
});

function settingsPanel() {
  const wrap = document.createElement('div');
  wrap.className = 'settings-list';

  const row = document.createElement('div');
  row.className = 'setting-row';
  const label = document.createElement('label');
  label.textContent = 'حالت نمایش';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'حالت نمایش');
  [
    ['lite', 'سبک — مناسب تبلت'],
    ['balanced', 'متعادل'],
    ['full', 'کامل']
  ].forEach(([value, title]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = title;
    select.append(option);
  });

  const saved = localStorage.getItem('lc-display-mode') || 'lite';
  select.value = saved;
  document.documentElement.dataset.displayMode = saved;
  select.addEventListener('change', () => {
    document.documentElement.dataset.displayMode = select.value;
    localStorage.setItem('lc-display-mode', select.value);
    notify('حالت نمایش ذخیره شد');
  });

  row.append(label, select);
  wrap.append(row);

  const note = document.createElement('p');
  note.className = 'modal-note';
  note.textContent = 'برای اجرای روان‌تر روی تبلت، حالت سبک را انتخاب کن. منوی بازی بدون صحنه‌ی سه‌بعدی سنگین اجرا می‌شود.';
  wrap.append(note);
  return wrap;
}

document.querySelectorAll('[data-action]').forEach(button => {
  button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'settings') {
      openModal('تنظیمات نمایش', settingsPanel());
    } else if (action === 'play') {
      notify('شهر قابل‌بازی هنوز ساخته نشده؛ فعلاً منوی بازی آماده‌سازی شده است');
    } else if (action === 'character') {
      notify('بخش ساخت و شخصی‌سازی شخصیت هنوز آماده نیست');
    } else if (action === 'social') {
      notify('بخش دوستان و ارتباط‌ها در مرحله‌ی بعد ساخته می‌شود');
    }
  });
});

const savedMode = localStorage.getItem('lc-display-mode') || 'lite';
document.documentElement.dataset.displayMode = savedMode;
