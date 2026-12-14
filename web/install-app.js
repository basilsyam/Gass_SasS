(() => {
  let installPrompt = null;
  let button;
  let dialog;

  const isInstalled = () =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    button?.remove();
    dialog?.remove();
  });

  document.addEventListener('DOMContentLoaded', () => {
    if (isInstalled()) return;

    button = document.createElement('button');
    button.type = 'button';
    button.className = 'install-app-button';
    button.textContent = 'تثبيت التطبيق';

    dialog = document.createElement('dialog');
    dialog.className = 'install-app-dialog';
    const title = document.createElement('h2');
    title.textContent = 'تثبيت التطبيق';
    const instructions = document.createElement('p');
    const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    instructions.textContent = isAppleMobile
      ? 'افتح الموقع في Safari، واضغط زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية».'
      : 'افتح قائمة المتصفح وابحث عن «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». على الكمبيوتر قد تظهر علامة التثبيت بجانب عنوان الموقع.';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'إغلاق';
    close.addEventListener('click', () => dialog.close());
    dialog.append(title, instructions, close);

    button.addEventListener('click', async () => {
      if (installPrompt) {
        const prompt = installPrompt;
        installPrompt = null;
        await prompt.prompt();
        await prompt.userChoice;
      } else {
        dialog.showModal();
      }
    });
    document.getElementById('footer-install').append(button);
    document.body.append(dialog);
  });
})();
