const passwordHelp = 'من 12 إلى 128 خانة. يمكنك استخدام حروف أو أرقام أو رموز، منفردة أو معًا.';
const slugHelp = 'استخدم حروفًا إنجليزية صغيرة أو أرقامًا، ويمكن الفصل بشرطة مثل gas-company.';
const usernameHelp = 'من 3 إلى 64 خانة. استخدم حروفًا إنجليزية أو أرقامًا أو نقطة أو شرطة أو شرطة سفلية.';
const ownerLoginHelp = 'أدخل اسم المستخدم هنا. للدخول بالبريد الإلكتروني افتح ';
const required = {
  username: 'أدخل اسم المستخدم.',
  email: 'أدخل البريد الإلكتروني للمالك.',
  password: 'أدخل كلمة المرور.',
  confirm: 'أعد كتابة كلمة المرور للتأكيد.',
  currentPassword: 'أدخل كلمة المرور الحالية.',
  newPassword: 'أدخل كلمة المرور الجديدة.',
  adminPassword: 'أدخل كلمة مرور المدير.',
  adminUsername: 'أدخل اسم مستخدم المدير.',
  adminName: 'أدخل اسم مدير الشركة.',
  fullName: 'أدخل اسم الموظف.',
  slug: 'أدخل معرّف الشركة. مثال صحيح هو gas-company.',
  branchId: 'اختر فرعًا للموظف.',
  planId: 'اختر الباقة.',
  branch: 'اختر نقطة التوزيع.',
};

function isNewPassword(field) {
  return field.autocomplete === 'new-password' && field.name !== 'confirm';
}

function helpFor(field) {
  if (isNewPassword(field)) return passwordHelp;
  if (field.name === 'slug') return slugHelp;
  if (field.name === 'adminUsername') return usernameHelp;
  return '';
}

function digits(value) {
  return value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
}

function problem(field) {
  const { name, form, validity, value } = field;
  const text = value.trim();
  const login = form.elements.namedItem('companySlug');
  if (validity.badInput) return 'أدخل رقمًا صحيحًا.';
  if (!text && value && isNewPassword(field)) return 'لا يمكن أن تتكوّن كلمة المرور من مسافات فقط.';
  if (!text && !(value && field.autocomplete === 'current-password')) {
    if (field.required || isNewPassword(field) || name === 'confirm' ||
        name === 'username' || (login && name === 'password')) {
      return required[name] || 'هذا الحقل مطلوب.';
    }
    return '';
  }
  if (isNewPassword(field)) {
    if (value.length < 12) return 'كلمة المرور قصيرة. أدخل 12 خانة على الأقل من حروف أو أرقام أو رموز.';
    if (value.length > 128) return 'كلمة المرور طويلة. الحد الأقصى 128 خانة.';
    if (form.elements.currentPassword?.value === value) return 'اختر كلمة مرور مختلفة عن الحالية.';
  }
  if (name === 'confirm' && value !== (form.elements.newPassword ?? form.elements.password)?.value) {
    return 'كلمتا المرور غير متطابقتين. أعد كتابة كلمة المرور نفسها.';
  }
  if (name === 'slug' || name === 'companySlug') {
    if (text.length < 2 || text.length > 60) return 'طول معرّف الشركة من خانتين إلى 60 خانة.';
    if (text.includes('_')) return 'استبدل الشرطة السفلية (_) بشرطة وسطية (-) مثل gas-company.';
    if (name === 'slug' && /[A-Z]/.test(text)) return 'اكتب المعرّف بحروف صغيرة مثل gas-company.';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(text)) return slugHelp;
  }
  if (login && name === 'username' && text.includes('@')) {
    return ownerLoginHelp;
  }
  if ((name === 'username' && !login) || name === 'adminUsername') {
    if (text.includes('@')) return 'اختر اسم مستخدم بدون علامة @ مثل ahmad.20.';
    if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(text)) return usernameHelp;
  }
  if (name === 'email' && (validity.typeMismatch || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text))) {
    return 'أدخل بريدًا إلكترونيًا صحيحًا مثل name@example.com.';
  }
  if (name === 'national' && !/^\d{9}$/.test(digits(text))) return 'أدخل رقم الهوية من 9 أرقام فقط.';
  if (name === 'phone' || (name === 'senderPhone' && field.required)) {
    const phone = digits(text);
    const pattern = field.type === 'tel' ? /^\+?[\d ()-]{7,22}$/ : /^\+?[\d -]{7,20}$/;
    if (!pattern.test(phone)) return 'راجع رقم الهاتف واستخدم أرقامًا مع رمز الدولة اختياريًا.';
    if (name === 'senderPhone' && !/^(?:\+|00)?\d{7,15}$/.test(phone.replace(/[ ()-]/g, ''))) {
      return 'أدخل رقم جوال المحوّل من 7 إلى 15 رقمًا.';
    }
  }
  if (name === 'price' || name === 'amount' || name === 'cost') {
    const amount = digits(text).replace('٫', '.');
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) return 'أدخل مبلغًا بمنزلتين عشريتين كحد أقصى مثل 25.50.';
    if (name !== 'cost' && Number(amount) === 0) return 'أدخل مبلغًا أكبر من صفر.';
    if (form.elements.durationDays && Number(amount) > 1000000) return 'الحد الأعلى لسعر الباقة مليون شيكل.';
  }
  if (validity.rangeUnderflow) return 'أقل قيمة مسموحة هي ' + field.min + '.';
  if (validity.rangeOverflow) return 'أكبر قيمة مسموحة هي ' + field.max + '.';
  if (validity.stepMismatch) return 'أدخل عددًا صحيحًا بدون كسور.';
  return validity.valid ? '' : field.validationMessage;
}

let nextId = 0;
function showFeedback(field, error) {
  const message = error || helpFor(field);
  let note = field.dataset.feedback && document.getElementById(field.dataset.feedback);
  if (!note && !message) return;
  if (!note) {
    // The password change screen already has a short hint inside the label.
    note = field.name === 'newPassword' ? field.parentElement.querySelector('small') : null;
    if (!note) {
      note = document.createElement('small');
      const wrapper = field.closest('.entry-password');
      if (wrapper) wrapper.append(note);
      else field.after(note);
    }
    note.id = 'feedback-' + (++nextId);
    note.className = 'field-feedback';
    field.dataset.feedback = note.id;
    field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '));
  }
  if (error) {
    field.setAttribute('aria-invalid', 'true');
    note.setAttribute('role', 'alert');
  } else {
    field.removeAttribute('aria-invalid');
    note.removeAttribute('role');
  }
  if (message === ownerLoginHelp) {
    if (!note.querySelector('a')) {
      const link = document.createElement('a');
      link.href = '/platform';
      link.textContent = 'صفحة مالك المنصة';
      note.replaceChildren(message, link);
    }
  } else if (note.textContent !== message) {
    note.textContent = message;
  }
  note.hidden = !message;
}

const fields = 'input[name]:not([type=checkbox]):not([type=radio]):not([type=file]),select[name],textarea[name]';
function checkForm(form) {
  let firstError;
  for (const field of form.querySelectorAll(fields)) {
    if (!field.willValidate) continue;
    const error = problem(field);
    showFeedback(field, error);
    if (error) firstError ??= field;
  }
  firstError?.focus();
  return Boolean(firstError);
}

// Native constraints can stop submission before the form emits a submit event.
const pending = new WeakSet();
document.addEventListener('invalid', event => {
  const field = event.target;
  const form = field.form;
  if (!form || !field.matches(fields)) return;
  event.preventDefault();
  if (pending.has(form)) return;
  pending.add(form);
  queueMicrotask(() => {
    pending.delete(form);
    checkForm(form);
  });
}, true);

document.addEventListener('submit', event => {
  if (checkForm(event.target)) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);

document.addEventListener('input', ({ target }) => {
  if (!target.form || !target.matches(fields)) return;
  if (target.hasAttribute('aria-invalid')) showFeedback(target, problem(target));
  if (isNewPassword(target) || target.name === 'currentPassword') {
    for (const related of target.form.querySelectorAll('[autocomplete="new-password"]')) {
      if (related !== target && related.value) showFeedback(related, problem(related));
    }
  }
});

document.addEventListener('focusout', ({ target, relatedTarget }) => {
  if (relatedTarget?.closest?.('button')) return;
  if (target.form && target.value && target.matches(fields) && target.willValidate) {
    showFeedback(target, problem(target));
  }
});

// Dialogs are mounted on demand by the bundled frontend.
const hintFields = 'input[autocomplete="new-password"],input[name="adminUsername"],input[name="slug"]';
function prepareHints(container) {
  for (const field of container.querySelectorAll(hintFields)) {
    if (!field.dataset.feedback) showFeedback(field, '');
  }
}
prepareHints(document);
new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) prepareHints(node);
    }
  }
}).observe(document.body, { childList: true, subtree: true });
