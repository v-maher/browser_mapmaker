import { useCallback, useEffect, useState } from 'react';
import type { SelectedArea, StorageStats, StudioMode } from './types';
import { getDefaultArea } from './lib/boundaries';
import { clearAllCache, getStorageStats } from './lib/storage';
import { Header } from './components/Header';
import { StorageModal } from './components/StorageModal';
import { AboutModal } from './components/AboutModal';
import { ContactModal } from './components/ContactModal';
import { ToastProvider, useToast } from './components/Toast';
import { TerrainStudio } from './components/modes/TerrainStudio';
import { DataMapStudio } from './components/modes/DataMapStudio';
import { GeoTopologyLab } from './components/modes/GeoTopologyLab';
import { UrbanPosters } from './components/modes/UrbanPosters';

function AppShell() {
  const [mode, setMode] = useState<StudioMode>('terrain');
  const [selectedArea, setSelectedArea] = useState<SelectedArea>(() => getDefaultArea());
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const { showToast } = useToast();

  const refreshStorage = useCallback(async () => {
    const stats = await getStorageStats();
    setStorageStats(stats);
  }, []);

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStorageOpen(false);
        setAboutOpen(false);
        setContactOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleClearCache = async () => {
    await clearAllCache();
    await refreshStorage();
    showToast('Local tile cache cleared', 'info');
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090e] text-zinc-100 overflow-hidden">
      <Header
        mode={mode}
        onModeChange={setMode}
        storageStats={storageStats}
        onOpenStorage={() => {
          void refreshStorage();
          setStorageOpen(true);
        }}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenContact={() => setContactOpen(true)}
      />

      {mode === 'terrain' && (
        <TerrainStudio
          selectedArea={selectedArea}
          onSelectArea={setSelectedArea}
          onCacheUpdated={() => void refreshStorage()}
        />
      )}
      {mode === 'datamap' && <DataMapStudio />}
      {mode === 'topology' && <GeoTopologyLab />}
      {mode === 'urban' && (
        <UrbanPosters onCacheUpdated={() => void refreshStorage()} />
      )}

      <StorageModal
        open={storageOpen}
        stats={storageStats}
        onClose={() => setStorageOpen(false)}
        onClear={handleClearCache}
      />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
