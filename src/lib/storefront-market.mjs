import { validMarket } from '../services/vendor/market-settings.mjs';

const dnsName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// The deployment owner binds DNS names. This selects a presentation context only.
export function storefrontMarket(host, configuration) {
  if (configuration === undefined) return 'PK';
  let bindings;
  try { bindings = JSON.parse(configuration); } catch { return null; }
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return null;
  const entries = Object.entries(bindings);
  if (!entries.length || entries.some(([domain, market]) => !dnsName.test(domain) || !validMarket(market))) return null;
  const domain = typeof host === 'string' ? host.toLowerCase() : '';
  return dnsName.test(domain) && Object.hasOwn(bindings, domain) ? bindings[domain] : null;
}
