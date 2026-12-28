import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import * as axeMatchers from 'vitest-axe/matchers';
import { expect, test, vi } from 'vitest';

expect.extend(axeMatchers);
import { Button, Checkbox, RadioGroup, SelectField, TextField } from './index';

const css = readFileSync(resolve(import.meta.dirname, 'forms.css'), 'utf8');

function ruleFor(selector: string): string {
  const bodies = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(',').map((part) => part.trim()).includes(selector))
    .map(([, , body]) => body);
  expect(bodies.length).toBeGreaterThan(0);
  return bodies.join('\n');
}

const sizes = [
  { value: 's', label: 'Small' },
  { value: 'l', label: 'Large' },
];

test('a button is named by its text, defaults to type button and runs on click', async () => {
  const onClick = vi.fn();
  render(<Button onClick={onClick}>Save</Button>);
  const button = screen.getByRole('button', { name: 'Save' });
  expect(button).toHaveAttribute('type', 'button');
  await userEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
});

test('a disabled button does not run', async () => {
  const onClick = vi.fn();
  render(
    <Button disabled onClick={onClick}>
      Save
    </Button>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onClick).not.toHaveBeenCalled();
});

test('a button can be used with the keyboard alone', async () => {
  const onClick = vi.fn();
  render(<Button onClick={onClick}>Save</Button>);
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await userEvent.keyboard(' ');
  expect(onClick).toHaveBeenCalledTimes(2);
});

test('buttons and controls are at least 44 pixels tall', () => {
  expect(ruleFor('.mf-button')).toContain('min-height: 44px');
  expect(ruleFor('.mf-input')).toContain('min-height: 44px');
  expect(ruleFor('.mf-choice')).toContain('min-height: 44px');
});

test('every control shows a visible focus outline', () => {
  for (const selector of ['.mf-button:focus-visible', '.mf-input:focus-visible', '.mf-choice input:focus-visible']) {
    expect(ruleFor(selector)).toMatch(/outline: [3-9]px solid/);
  }
  expect(css).not.toMatch(/outline:\s*(none|0)/);
});

test('a text field is named by its label and takes typing', async () => {
  render(<TextField label="Clinic name" />);
  const input = screen.getByRole('textbox', { name: 'Clinic name' });
  await userEvent.type(input, 'North');
  expect(input).toHaveValue('North');
});

test('a hint and an error describe the field, and the error is announced', () => {
  render(<TextField label="Code" hint="Six digits" error="Too short" required />);
  const input = screen.getByRole('textbox', { name: 'Code' });
  expect(input).toHaveAccessibleDescription('Six digits Too short');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAttribute('aria-required', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('Too short');
});

test('a field without an error is not marked invalid', () => {
  render(<TextField label="Code" />);
  const input = screen.getByRole('textbox', { name: 'Code' });
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).not.toHaveAttribute('aria-describedby');
});

test('two fields never share an id', () => {
  render(
    <>
      <TextField label="One" />
      <TextField label="Two" />
    </>,
  );
  expect(screen.getByLabelText('One')).not.toBe(screen.getByLabelText('Two'));
});

test('a select is named by its label and chosen with the keyboard', async () => {
  render(<SelectField label="Size" options={sizes} placeholder="Choose" />);
  const select = screen.getByRole('combobox', { name: 'Size' });
  expect(screen.getByRole('option', { name: 'Choose' })).toBeInTheDocument();
  await userEvent.tab();
  expect(select).toHaveFocus();
  await userEvent.selectOptions(select, 'l');
  expect(select).toHaveValue('l');
});

test('a checkbox is named by its label and toggled with the space key', async () => {
  const onChange = vi.fn();
  render(<Checkbox label="Remind me" onChange={onChange} />);
  const box = screen.getByRole('checkbox', { name: 'Remind me' });
  await userEvent.tab();
  expect(box).toHaveFocus();
  await userEvent.keyboard(' ');
  expect(box).toBeChecked();
  expect(onChange).toHaveBeenCalledTimes(1);
});

function Controlled() {
  const [value, setValue] = useState('s');
  return <RadioGroup legend="Size" name="size" options={sizes} value={value} onChange={setValue} />;
}

test('a radio group is named by its legend and moves with the arrow keys', async () => {
  render(<Controlled />);
  expect(screen.getByRole('group', { name: 'Size' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Small' })).toBeChecked();
  await userEvent.tab();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('radio', { name: 'Large' })).toBeChecked();
});

test('a radio group shows its error', () => {
  render(<RadioGroup legend="Size" name="size" options={sizes} error="Pick one" />);
  expect(screen.getByRole('group', { name: 'Size' })).toHaveAccessibleDescription('Pick one');
});

test('a form of every part has no accessibility violations', async () => {
  const { container } = render(
    <form>
      <TextField label="Name" hint="As on the card" />
      <TextField label="Code" error="Too short" />
      <SelectField label="Size" options={sizes} />
      <Checkbox label="Remind me" />
      <RadioGroup legend="Contact" name="contact" options={sizes} />
      <Button variant="primary" type="submit">
        Save
      </Button>
    </form>,
  );
  expect(await axe(container)).toHaveNoViolations();
});
