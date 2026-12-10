const registrationRules = new WeakMap();

function canRegister(form) {
  if (form.hasAttribute("data-registration-locked")) return false;
  for (const field of form.elements) {
    if (!field.willValidate) continue;
    if (!field.validity.valid || (field.required && !field.value.trim())) return false;
  }
  return registrationRules.get(form)?.() ?? true;
}

function updateRegistration(form) {
  const disabled = !canRegister(form);
  for (const button of form.querySelectorAll('button[type="submit"]')) button.disabled = disabled;
}

function lockRegistration(form, locked) {
  form.toggleAttribute("data-registration-locked", locked);
  updateRegistration(form);
}

function setRegistrationRule(form, rule) {
  registrationRules.set(form, rule);
  updateRegistration(form);
}

for (const type of ["input", "change"]) {
  document.addEventListener(type, (event) => {
    if (event.target.form) updateRegistration(event.target.form);
  });
}

document.addEventListener("reset", (event) => {
  const form = event.target;
  queueMicrotask(() => updateRegistration(form));
});

document.addEventListener("submit", (event) => {
  if (canRegister(event.target)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
