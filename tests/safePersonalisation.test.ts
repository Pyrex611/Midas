import { describe, it, expect } from 'vitest';
import { cleanPersonName, greetingFirstName } from '../server/lib/nameClean';
import { personalisationService } from '../server/services/personalisation.service';

describe('name cleaning', () => {
  it.each([
    ['JOHN SMITH DDS', 'John Smith'],
    ['SARAH O\'BRIEN, MD', "Sarah O'Brien"],
    ['MARY-ANN MCDONALD PA-C', 'Mary-Ann McDonald'],
    ['jane doe', 'Jane Doe'],
    ['Aoife McGrath', 'Aoife McGrath'],
  ])('%s -> %s', (input, expected) => expect(cleanPersonName(input)).toBe(expected));

  it('skips titles in greetings and rejects initials', () => {
    expect(greetingFirstName('DR. ANA LOPEZ')).toBe('Ana');
    expect(greetingFirstName('J')).toBeNull();
    expect(greetingFirstName('')).toBeNull();
  });
});

const lead = (over: any = {}) => ({ id: 'l1', email: 'x@y.com', name: 'JOHN SMITH DDS', company: 'Bright Smiles', status: 'NEW', ...over });
const render = (body: string, l: any = lead(), subject = 'Hello') => personalisationService.personalise(l, subject, body, null, 'Ada', null);

describe('safe personalisation', () => {
  it('greets imported ALL CAPS names properly', () => {
    expect(render('Hi {{firstName|there}},').body).toBe('Hi John,');
  });

  it('reports variables that have no value and no fallback', () => {
    const out = render('Hi {{firstName}}, about {{custom_topic}} at {{company}}');
    expect(out.unresolved).toEqual(['custom_topic']);
  });

  it('does not report variables that fall back', () => {
    expect(render('About {{custom_topic|your practice}}').unresolved).toEqual([]);
  });

  it('never treats lead data as wording choices', () => {
    const out = render('Hello {{company}}', lead({ company: 'Acme {Inc|LLC}' }));
    expect(out.body).toBe('Hello Acme {Inc|LLC}');
  });

  it('chooses the same wording for the same lead every time', () => {
    const body = '{Hi|Hey|Hello} there, {quick|short} note.';
    const first = render(body).body;
    for (let i = 0; i < 20; i++) expect(render(body).body).toBe(first);
  });

  it('still supports wording choices around variables', () => {
    const out = render('{Hi {{firstName}}|Hello {{firstName}}}').body;
    expect(['Hi John', 'Hello John']).toContain(out);
  });

  it('resolves single-brace variables before Spintax so {firstName|there} never sends the option name', () => {
    expect(render('Hi {firstName|there},').body).toBe('Hi John,');
    expect(render('Hi {firstName|there},', lead({ name: null })).body).toBe('Hi there,');
    expect(render('At {company}').body).toBe('At Bright Smiles');
    expect(render('Hi {{firstName|there}}, at {company}').body).toBe('Hi John, at Bright Smiles');
  });

  it('keeps plain Spintax choices working alongside single-brace variables', () => {
    const out = render('{Hi|Hello} {firstName|there}').body;
    expect(['Hi John', 'Hello John']).toContain(out);
  });
});
