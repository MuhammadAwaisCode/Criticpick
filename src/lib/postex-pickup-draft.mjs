export const pickupModes = ['undecided','central','vendor'];
export function isPickupDraft(value) {
  return !!value && pickupModes.includes(value.draft_mode) && Number.isSafeInteger(value.revision) && value.revision>=0 && value.revision<=2147483647 && value.booking_enabled===false;
}
export function parsePickupDraftForm(form) {
  const mode=form.get('mode'), raw=form.get('revision');
  if(!pickupModes.includes(mode)||typeof raw!=='string'||!/^(0|[1-9]\d{0,9})$/.test(raw)) return null;
  const revision=Number(raw);
  return Number.isSafeInteger(revision)&&revision<2147483647?{p_revision:revision,p_mode:mode}:null;
}
