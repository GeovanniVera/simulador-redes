import { useEffect } from 'react';
import { isTauriRuntime } from './api/tauriBridge';
import { useGameStore } from './store';
import { Desktop } from './ui/Desktop';
import { EmployeeDesktop } from './ui/EmployeeDesktop';
import { LoginScreen } from './ui/LoginScreen';
import { CompanyWorld2D } from './ui/world/CompanyWorld2D';

export function App() {
  const initBackend = useGameStore((s) => s.initBackend);
  const currentUser = useGameStore((s) => s.currentUser);
  const appMode = useGameStore((s) => s.appMode);

  useEffect(() => {
    void initBackend();
  }, [initBackend]);

  if (isTauriRuntime() && !currentUser) {
    return <LoginScreen />;
  }

  if (appMode === 'world') {
    return <CompanyWorld2D />;
  }

  if (appMode === 'employee-pc') {
    return <EmployeeDesktop />;
  }

  return <Desktop />;
}

export default App;
