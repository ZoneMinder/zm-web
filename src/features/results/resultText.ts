import { useTranslation } from 'react-i18next';

/** The labels detection models give a vehicle or a person, in the page's language. */
export function useLabelText(): (label: string) => string {
  const { t } = useTranslation();
  return (label) => {
    switch (label) {
      case 'person': return t('Person');
      case 'car': return t('Car');
      case 'truck': return t('Truck');
      case 'bus': return t('Bus');
      case 'motorcycle': return t('Motorcycle');
      case 'bicycle': return t('Bicycle');
      default: return label;
    }
  };
}

/** Which way it went, or null for what this version does not know. */
export function useDirectionText(): (direction: string) => string | null {
  const { t } = useTranslation();
  return (direction) => {
    switch (direction) {
      case 'left': return t('to the left');
      case 'right': return t('to the right');
      case 'towards': return t('towards the camera');
      case 'away': return t('away from the camera');
      case 'still': return t('standing still');
      case 'forward': return t('forwards along the road');
      case 'reverse': return t('backwards along the road');
      default: return null;
    }
  };
}
