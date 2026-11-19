import { readFileSync } from 'node:fs';

/** An office a person can call or visit for help, from contacts/ng.json. */
export interface Contact {
  id: string;
  name: string;
  state: string;
  /** What the office helps with. The model reads this to choose; the page does not show it. */
  for: string;
  address?: string;
  /** Digits only, as dialled in Nigeria. */
  phones: string[];
  email?: string;
  website?: string;
  hours?: string;
  /** Where the details were checked. */
  source: string;
}

/** What the page shows for a contact. */
export type ContactCard = Omit<Contact, 'for' | 'source' | 'state'>;

export const card = ({ for: _for, source: _source, state: _state, ...rest }: Contact): ContactCard => rest;

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value === value.trim();
const optional = (value: unknown): boolean => value === undefined || text(value);

/** The help directory. Throws on a malformed entry, so a bad edit fails at startup rather than in a reply. */
export function readContacts(file: URL = new URL('../contacts/ng.json', import.meta.url)): Contact[] {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const list = typeof raw === 'object' && raw !== null && 'contacts' in raw ? raw.contacts : undefined;
  if (!Array.isArray(list)) throw new Error('contacts/ng.json: missing "contacts"');
  const seen = new Set<string>();
  return list.map((item: unknown, i): Contact => {
    const c = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const where = `contacts/ng.json entry ${i + 1}`;
    if (!text(c.id) || !/^[a-z0-9-]+$/.test(c.id) || seen.has(c.id)) throw new Error(`${where}: id must be unique lowercase letters, digits and hyphens`);
    seen.add(c.id);
    if (!text(c.name) || !text(c.state) || !text(c.for) || !text(c.source)) throw new Error(`${where}: needs name, state, for and source`);
    if (!Array.isArray(c.phones) || !c.phones.every((p: unknown) => typeof p === 'string' && /^\d{3,11}$/.test(p))) throw new Error(`${where}: phones must be digit strings`);
    if (!optional(c.address) || !optional(c.email) || !optional(c.hours)) throw new Error(`${where}: address, email and hours must be text when given`);
    if (c.website !== undefined && !(text(c.website) && c.website.startsWith('https://'))) throw new Error(`${where}: website must be an https address`);
    const contact: Contact = { id: c.id, name: c.name, state: c.state, for: c.for, phones: c.phones as string[], source: c.source };
    if (typeof c.address === 'string') contact.address = c.address;
    if (typeof c.email === 'string') contact.email = c.email;
    if (typeof c.website === 'string') contact.website = c.website;
    if (typeof c.hours === 'string') contact.hours = c.hours;
    return contact;
  });
}
