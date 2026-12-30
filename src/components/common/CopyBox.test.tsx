import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CopyBox } from './CopyBox';

const COMMAND = 'fetch_detectors.sh /models yolox_s';
const clipboard = (value: unknown) => Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
const copy = () => {
  render(<CopyBox text={COMMAND} />);
  expect(screen.getByText(COMMAND)).toHaveAttribute('dir', 'ltr');
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
};

describe('CopyBox', () => {
  afterEach(() => { clipboard(undefined); });

  it('copies the text', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard({ writeText });
    copy();
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(COMMAND);
  });

  // A page over plain http has no clipboard, as on many servers at home.
  it('copies the selected text without a clipboard', async () => {
    let selected = '';
    document.execCommand = vi.fn(() => { selected = String(getSelection()); return true; });
    copy();
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    expect(selected).toBe(COMMAND);
  });

  it('leaves it selected, and says so, when it cannot copy', async () => {
    clipboard({ writeText: vi.fn().mockRejectedValue(new Error('no')) });
    document.execCommand = vi.fn(() => false);
    copy();
    expect(await screen.findByText('Could not copy it. The text is selected, so you can copy it yourself.')).toBeInTheDocument();
    expect(String(getSelection())).toBe(COMMAND);
  });
});
