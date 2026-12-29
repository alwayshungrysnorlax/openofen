import { useUi } from './context';

/** One tap, no question, in every connected state. */
export function StopButton({ small = false }: { small?: boolean }) {
  const { store, t } = useUi();
  return (
    <button class={small ? 'stop small' : 'stop'} onClick={() => void store.stop()}>
      {store.snapshot.value.stopping && !small ? t('stop.again') : t('stop')}
    </button>
  );
}
