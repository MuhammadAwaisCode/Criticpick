const options = {
  storeTheme: ['Light', 'Dark', 'System'],
  cardStyle: ['Standard', 'Compact', 'Minimal', 'Bordered'],
  defaultLanguage: ['English', 'Urdu', 'Arabic'],
  timezone: ['Asia/Karachi', 'Europe/London', 'America/New_York', 'Asia/Dubai']
};
export function storePreferences(value) {
  const keys = ['primaryColor','accentColor', ...Object.keys(options), 'whatsappNumber','businessHours','physicalAddress'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value,k) || typeof value[k] !== 'string')) throw Error('Invalid store preferences.');
  const result = Object.fromEntries(keys.map(k => [k,value[k]]));
  for (const k of ['primaryColor','accentColor']) {
    if (!/^#[0-9a-f]{6}$/i.test(result[k])) throw Error('Enter a six-digit brand color.');
    result[k] = result[k].toLowerCase();
  }
  for (const [k,allowed] of Object.entries(options)) if (!allowed.includes(result[k])) throw Error('Invalid store preference.');
  result.whatsappNumber = result.whatsappNumber.trim();
  if (result.whatsappNumber && !/^\+[1-9][0-9]{7,14}$/.test(result.whatsappNumber)) throw Error('Use an international WhatsApp number, without spaces.');
  for (const [k,max] of [['businessHours',200],['physicalAddress',500]]) {
    if (result[k].length > max || /[\x00-\x1f\x7f-\x9f]/.test(k === 'physicalAddress' ? result[k].replace(/[\r\n\t]/g,'') : result[k])) throw Error('Invalid support details.');
    result[k]=result[k].trim();
  }
  return result;
}
