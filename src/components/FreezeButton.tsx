import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import Button from './buttons/Button';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

export default function FreezeButton() {
  const lang = useLocale();
  const stopAllowed = useQuery(api.testing.stopAllowed) ?? false;
  const defaultWorld = useQuery(api.world.defaultWorldStatus);

  const frozen = defaultWorld?.status === 'stoppedByDeveloper';
  const pauseReason = frozen ? defaultWorld?.pauseReason : undefined;

  const unfreeze = useMutation(api.testing.resume);
  const freeze = useMutation(api.testing.stop);

  const flipSwitch = async () => {
    if (frozen) {
      console.log('Unfreezing');
      await unfreeze();
    } else {
      console.log('Freezing');
      await freeze();
    }
  };

  return !stopAllowed ? null : (
    <>
      <Button
        onClick={flipSwitch}
        className="hidden lg:block"
        title={
          frozen
            ? pauseReason
              ? t(lang, 'ui.footer.pause.titleReason', { reason: pauseReason })
              : t(lang, 'ui.footer.resume.title')
            : t(lang, 'ui.footer.pause.title')
        }
        imgUrl="/assets/star.svg"
      >
        {frozen ? t(lang, 'ui.footer.resume') : t(lang, 'ui.footer.pause')}
      </Button>
    </>
  );
}
