// Pure validation for the plan file. Prices are integer paise; no floating-point money anywhere.
const CODE = /^[A-Z0-9_]{3,40}$/;
export const MIN_CHARGE_MINOR = 100; // Razorpay's smallest charge is Rs 1.00

export function validatePlans(file) {
  const errors = []; const plans = [];
  if (!file || !Array.isArray(file.plans) || file.plans.length === 0) return { errors: ['The file must contain a non-empty "plans" array.'], plans };
  const seen = new Set();
  file.plans.forEach((plan, index) => {
    const at = `plans[${index}]`;
    const bad = (message) => errors.push(`${at}: ${message}`);
    if (typeof plan.code !== 'string' || !CODE.test(plan.code)) bad('code must be 3 to 40 characters of A-Z, 0-9 and _.');
    else if (seen.has(plan.code)) bad(`duplicate code ${plan.code}.`); else seen.add(plan.code);
    if (typeof plan.name !== 'string' || !plan.name.trim() || plan.name.length > 80) bad('name is required (max 80 characters).');
    if (plan.description !== undefined && (typeof plan.description !== 'string' || plan.description.length > 400)) bad('description must be text up to 400 characters.');
    if (!Number.isSafeInteger(plan.amountMinor) || plan.amountMinor < 0) bad('amountMinor must be a whole number of paise (for example 49900 for Rs 499).');
    if (!Number.isInteger(plan.durationDays) || plan.durationDays < 1 || plan.durationDays > 800) bad('durationDays must be a whole number from 1 to 800.');
    if (typeof plan.isActive !== 'boolean') bad('isActive must be true or false.');
    if (plan.isActive === true && Number.isSafeInteger(plan.amountMinor) && plan.amountMinor < MIN_CHARGE_MINOR) bad(`an active plan must cost at least ${MIN_CHARGE_MINOR} paise.`);
    if (!Array.isArray(plan.entitlements) || plan.entitlements.length === 0 || plan.entitlements.some((e) => typeof e !== 'string' || !CODE.test(e))) bad('entitlements must be a non-empty list of codes like PREMIUM_MOCK_TESTS.');
    plans.push({ ...plan, sortOrder: Number.isInteger(plan.sortOrder) ? plan.sortOrder : index });
  });
  return { errors, plans: errors.length ? [] : plans };
}
