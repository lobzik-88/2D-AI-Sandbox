import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import Button from './buttons/Button';

export default function FreezeButton() {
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
              ? `Пауза: ${pauseReason}. Нажми «Продолжить», когда LLM снова доступна.`
              : 'Продолжить игру'
            : 'When freezing a world, the agents will take some time to stop what they are doing before they become frozen. '
        }
        imgUrl="/assets/star.svg"
      >
        {frozen ? 'Продолжить' : 'Пауза'}
      </Button>
    </>
  );
}
