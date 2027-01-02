import { describe, expect, it } from 'vitest';
import { defaultsFor } from './useDetectionSettings';

const MODELS = [{ name: 'server' }, { name: 'any' }, { name: 'small', input_size: 320 }];
/** As zm-api answers: a saved model built for one size puts it in the defaults. */
const defaults = (input_size: number) => ({ model_path: 'server', input_size, conf_threshold: 0.35 });

describe('defaultsFor', () => {
  it.each([
    ['nothing changed', {}, {}, 640, 640],
    ['a saved model that is kept', { model_path: 'small' }, { model_path: 'small' }, 320, 320],
    ['the server\'s model by name', { model_path: 'server' }, {}, 640, 640],
    ['a model built for one size', { model_path: 'small' }, {}, 640, 320],
    ['a model that takes any size', { model_path: 'any' }, {}, 640, 640],
    ['away from a model built for one size', { model_path: 'any' }, { model_path: 'small' }, 320, ''],
    ['back to the server\'s model from one', {}, { model_path: 'small' }, 320, ''],
  ])('knows the picture size for %s', (_name, value, saved, given, expected) => {
    expect(defaultsFor(value, saved, defaults(given), MODELS)).toEqual({ ...defaults(given), input_size: expected });
  });

  // A zm-api that says what each model brings. `plain` brings nothing of its own.
  const KNOWN = [
    { name: 'server', input_size: 640, settings: { input_size: 640, conf_threshold: 0.25, model_format: 'yolox' } },
    { name: 'fine', input_size: 640, settings: { input_size: 640, conf_threshold: 0.5, model_format: 'd_fine' } },
    { name: 'plain', settings: {} },
  ];
  it.each([
    ['nothing changed', {}, {}, 0.25, 0.25],
    ['a model with its own', { model_path: 'fine' }, {}, 0.25, 0.5],
    ['back to the server\'s model', {}, { model_path: 'fine' }, 0.5, 0.25],
    ['a model without one, where the last model hides the server\'s', { model_path: 'plain' }, { model_path: 'fine' }, 0.5, ''],
    ['a model without one, where the server\'s is configured', { model_path: 'plain' }, {}, 0.6, 0.6],
  ])('knows the confidence for %s', (_name, value, saved, given, expected) => {
    expect(defaultsFor(value, saved, { ...defaults(640), conf_threshold: given }, KNOWN).conf_threshold).toBe(expected);
  });
});
