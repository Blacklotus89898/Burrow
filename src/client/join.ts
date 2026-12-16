import type { Refusal } from '../shared/protocol.ts';

const TEXT: Record<Refusal | 'unreachable' | 'replaced', string> = {
  password: 'Wrong password.',
  name: 'Use 3 to 16 letters, digits, - or _ for your name.',
  taken: 'This name belongs to someone else. Choose another one.',
  full: 'The game is full. Try again later.',
  version: 'Burrow was updated. Reload the page.',
  wait: 'Too many wrong passwords. Wait one minute.',
  unreachable: 'The server does not answer. Try again in a moment.',
  replaced: 'You joined from another window, so this one stopped.',
};

/** The name's key proves that it is yours. The password is never stored. */
interface Stored {
  name: string;
  keys: Record<string, string>;
}

function load(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem('burrow') ?? '');
    if (typeof s.name === 'string' && typeof s.keys === 'object' && s.keys) return s;
  } catch {
    // nothing stored yet
  }
  return { name: '', keys: {} };
}

export class JoinForm {
  private form = document.getElementById('join') as HTMLFormElement;
  private button = this.form.querySelector('button')!;
  private reload = document.getElementById('reload')!;

  constructor(onJoin: (name: string, password: string) => void) {
    this.field('name').value = load().name;
    this.reload.addEventListener('click', () => location.reload());
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.button.disabled = true;
      onJoin(this.field('name').value.trim(), this.field('password').value);
    });
  }

  show(why: keyof typeof TEXT | null): void {
    this.form.querySelector('p')!.textContent = why ? TEXT[why] : '';
    this.reload.hidden = why !== 'version';
    this.button.disabled = false;
    this.form.hidden = false;
    document.body.classList.add('out');
    this.field(this.field('name').value ? 'password' : 'name').focus();
  }

  welcome(name: string, key: string): void {
    const stored = load(); // again: another tab may have added a key meanwhile
    stored.name = name;
    stored.keys[name.toLowerCase()] = key;
    localStorage.setItem('burrow', JSON.stringify(stored));
    this.form.hidden = true;
    document.body.classList.remove('out');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  key(name: string): string | undefined {
    return load().keys[name.toLowerCase()];
  }

  private field(name: string): HTMLInputElement {
    return this.form.elements.namedItem(name) as HTMLInputElement;
  }
}
