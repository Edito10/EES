import { useEffect, useState } from 'react';
import { getPWAState, subscribePWAState, triggerPWAInstall } from '../lib/pwaStore';

export function usePWAInstall() {
  const [state, setState] = useState(getPWAState);

  useEffect(() => {
    setState(getPWAState());
    return subscribePWAState(() => {
      setState(getPWAState());
    });
  }, []);

  return {
    isInstallable: state.isInstallable,
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    install: triggerPWAInstall,
  };
}
