import type { ArcadeAudio } from './engine/audio';
import { el } from './engine/game-session';
import type { ParentGateChallenge } from './parent-gate';
import { PROFILE_AGE_BANDS, type AgeBandId, type ProfileStore } from './profile-store';

interface ProfileScreenOptions {
  app: HTMLElement;
  profiles: ProfileStore;
  parentGate: ParentGateChallenge;
  audio: ArcadeAudio;
  /** A driver is chosen and the gate is locked again. */
  onReady(): void;
}

const MAX_NAME_LENGTH = 14;

/** Welcome → grown-up check → pick or add a driver. */
export function openProfileScreen({ app, profiles, parentGate, audio, onReady }: ProfileScreenOptions): void {
  if (app.querySelector('.profile-screen')) return;
  const screen = el('div', 'profile-screen');
  app.append(screen);

  const canClose = profiles.getActiveProfile() !== null;
  const close = () => {
    parentGate.reset();
    screen.remove();
  };
  const done = () => {
    close();
    audio.play('go');
    onReady();
  };

  const show = (title: string, ...content: Node[]) => {
    const card = el('section', 'card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    card.append(el('h1', '', title), ...content);
    screen.replaceChildren(card);
    card.querySelector<HTMLElement>('input, button')?.focus();
  };

  const showWelcome = () => {
    show(
      'Kidz Gamez',
      el('p', 'goal', 'Build a vehicle, drive around the arcade and win coins.'),
      actions(button('Let’s go', showGate)),
    );
  };

  const showGate = () => {
    const challenge = parentGate.createChallenge();
    const answer = textInput('answer');
    answer.inputMode = 'numeric';
    const error = errorLine();
    const form = createForm(
      [field(`Grown-ups: what is ${challenge.prompt}?`, answer), error],
      [button('Continue'), ...(canClose ? [button('Cancel', close)] : [])],
      () => {
        if (parentGate.verifyAnswer(challenge, Number(answer.value.trim() || NaN))) {
          if (profiles.getProfiles().length > 0) showPicker();
          else showCreate();
          return;
        }
        audio.play('oops');
        showGate();
        screen.querySelector('.form-error')!.textContent = 'Not quite. Here is a new one.';
      },
    );
    show('Ask a grown-up', form);
  };

  const showPicker = () => {
    const list = el('div', 'driver-list');
    for (const profile of profiles.getProfiles()) {
      const { min, max } = profile.ageBand;
      const driver = button(profile.name, () => {
        if (profiles.selectProfile(profile.id).ok) done();
      });
      driver.classList.add('driver');
      driver.append(el('small', '', `Ages ${min}–${max}`));
      list.append(driver);
    }
    show('Who’s driving?', list, actions(button('Add a driver', showCreate)));
  };

  const showCreate = () => {
    const name = textInput('name');
    name.maxLength = MAX_NAME_LENGTH;
    const ages = el('fieldset', 'age-options');
    ages.append(el('legend', '', 'Age'));
    (Object.keys(PROFILE_AGE_BANDS) as AgeBandId[]).forEach((id, i) => {
      const { min, max } = PROFILE_AGE_BANDS[id];
      const radio = el('input');
      Object.assign(radio, { type: 'radio', name: 'age', value: id, checked: i === 1 });
      const label = el('label');
      label.append(radio, el('span', '', `${min}–${max}`));
      ages.append(label);
    });
    const error = errorLine();
    const form = createForm(
      [
        field('Driver nickname', name),
        ages,
        el('p', 'hint', 'Age decides which games are open. Everything stays on this device.'),
        error,
      ],
      [button('Start driving')],
      () => {
        const ageBandId = new FormData(form).get('age') as AgeBandId;
        const result = profiles.createProfile({ name: name.value, ageBandId });
        if (result.ok) done();
        else error.textContent = result.error;
      },
    );
    show('New driver', form);
  };

  if (canClose) showGate();
  else showWelcome();
}

function button(label: string, onClick?: () => void): HTMLButtonElement {
  const node = el('button', 'button', label);
  node.type = onClick ? 'button' : 'submit';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

function actions(...buttons: HTMLButtonElement[]): HTMLElement {
  const row = el('div', 'actions');
  buttons.slice(1).forEach((entry) => entry.classList.add('button--quiet'));
  row.append(...buttons);
  return row;
}

function textInput(name: string): HTMLInputElement {
  const input = el('input');
  Object.assign(input, { type: 'text', name, autocomplete: 'off', required: true });
  return input;
}

function field(label: string, input: HTMLInputElement): HTMLElement {
  const wrapper = el('label', 'field');
  wrapper.append(el('span', '', label), input);
  return wrapper;
}

function errorLine(): HTMLElement {
  const line = el('p', 'form-error');
  line.setAttribute('role', 'alert');
  return line;
}

function createForm(content: Node[], buttons: HTMLButtonElement[], onSubmit: () => void): HTMLFormElement {
  const form = el('form');
  form.append(...content, actions(...buttons));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit();
  });
  return form;
}
