import Game from './components/Game.tsx';

import { ToastContainer, toast } from 'react-toastify';
import starImg from '../assets/star.svg';
import helpImg from '../assets/help.svg';
import mapImg from '../assets/map.svg';
import MapEditorModal from './components/MapEditorModal.tsx';
// import { UserButton } from '@clerk/clerk-react';
// import { Authenticated, Unauthenticated } from 'convex/react';
// import LoginButton from './components/buttons/LoginButton.tsx';
import { useEffect, useState } from 'react';
import ReactModal from 'react-modal';
import MusicButton from './components/buttons/MusicButton.tsx';
import Button from './components/buttons/Button.tsx';
import InteractButton from './components/buttons/InteractButton.tsx';
import FreezeButton from './components/FreezeButton.tsx';
import LoginModal from './components/LoginModal.tsx';
import AccountBadge from './components/AccountBadge.tsx';
import { HUMAN_IDLE_TOO_LONG, MAX_HUMAN_PLAYERS } from '../convex/constants.ts';
import { t } from '../convex/i18n';
import { useLocale } from './locale.ts';
import LanguageToggle from './components/buttons/LanguageToggle.tsx';
import WorldMenu from './components/WorldMenu.tsx';
import WorldMenuButton from './components/buttons/WorldMenuButton.tsx';
import SetupWizard from './components/SetupWizard.tsx';
import { clearPlayerToken, getPlayerToken } from './playerToken.ts';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from '../convex/_generated/api';
export default function Home() {
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [mapEditorOpen, setMapEditorOpen] = useState(false);
  const [worldMenuOpen, setWorldMenuOpen] = useState(false);
  const [worldMenuBusy, setWorldMenuBusy] = useState(false);
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const setupState = useQuery(api.worldLifecycle.setupState);
  const cityName = worldState?.world?.cityName?.trim() || null;
  const lang = useLocale();
  const worldLanguage = worldState?.world?.locale ?? 'ru';
  const convex = useConvex();
  const wipeWorld = useMutation(api.worldLifecycle.wipeWorld);
  const token = getPlayerToken() || '';
  const isAdmin = useQuery(api.accounts.me, { token })?.role === 'meatAdmin';
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const idleMinutes = Math.round(HUMAN_IDLE_TOO_LONG / 60000);

  const exportFailedMessage = () => t(lang, 'ui.worldMenu.exportFailed');

  const handleExportContent = async () => {
    if (!worldId) {
      toast.error(exportFailedMessage());
      return;
    }
    setWorldMenuBusy(true);
    try {
      const { files } = await convex.query(api.exports.chronicleExport, { worldId, token });
      for (let i = 0; i < files.length; i++) {
        downloadTextFile(files[i].name, files[i].content, 'text/markdown;charset=utf-8');
        if (i + 1 < files.length) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    } catch (e) {
      toast.error(exportErrorMessage(e) || exportFailedMessage());
    } finally {
      setWorldMenuBusy(false);
    }
  };

  const handleExportResults = async () => {
    if (!worldId) {
      toast.error(exportFailedMessage());
      return;
    }
    setWorldMenuBusy(true);
    try {
      const report = await convex.query(api.exports.runReportExport, { worldId, token });
      downloadTextFile('run-report.md', report.markdown, 'text/markdown;charset=utf-8');
      await new Promise((resolve) => setTimeout(resolve, 200));
      downloadTextFile('run-report.csv', report.csv, 'text/csv;charset=utf-8');
    } catch (e) {
      toast.error(exportErrorMessage(e) || exportFailedMessage());
    } finally {
      setWorldMenuBusy(false);
    }
  };

  const handleWipeWorld = async () => {
    setWorldMenuBusy(true);
    try {
      await wipeWorld({ token });
      clearPlayerToken();
      setWorldMenuOpen(false);
    } catch (e) {
      toast.error(exportErrorMessage(e) || t(lang, 'ui.worldMenu.wipeFailed'));
    } finally {
      setWorldMenuBusy(false);
    }
  };

  if (setupState === undefined) {
    return (
      <main className="relative flex min-h-screen flex-col items-center justify-center font-body game-background" />
    );
  }
  if (!setupState.hasWorld) {
    return (
      <main className="relative flex min-h-screen flex-col items-center justify-center p-4 font-body game-background">
        <div className="bg-brown-800 text-brown-100 border border-brown-900 rounded-lg p-5 text-center max-w-[460px]">
          <p className="text-sm">{t(lang, 'ui.setup.noWorld')}</p>
        </div>
      </main>
    );
  }
  if (setupState.needsSetup) {
    return <SetupWizard />;
  }
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-between font-body game-background">
      <ReactModal
        isOpen={helpModalOpen}
        onRequestClose={() => setHelpModalOpen(false)}
        style={modalStyles}
        contentLabel={t(lang, 'app.help.title')}
        ariaHideApp={false}
      >
        <div className="font-body">
          <h1 className="text-center text-6xl font-bold font-display game-title">
            {t(lang, 'app.help.title')}
          </h1>
          <p>
            {t(lang, 'app.help.welcome')} <i>{t(lang, 'app.help.observe')}</i>{' '}
            {t(lang, 'app.help.or')} <i>{t(lang, 'app.help.participate')}</i>.
          </p>
          <h2 className="text-4xl mt-4">{t(lang, 'app.help.section.observe')}</h2>
          <p>{t(lang, 'app.help.observe.text')}</p>
          <h2 className="text-4xl mt-4">{t(lang, 'app.help.section.participate')}</h2>
          <p>{t(lang, 'app.help.participate.text')}</p>
          <p className="text-2xl mt-2">{t(lang, 'app.help.controls')}</p>
          <p className="mt-4">{t(lang, 'app.help.controls.click')}</p>
          <p className="mt-4">{t(lang, 'app.help.controls.talk')}</p>
          <p className="mt-4">
            {t(lang, 'app.help.limit', { max: MAX_HUMAN_PLAYERS, min: idleMinutes })}
          </p>
        </div>
      </ReactModal>
      {/*<div className="p-3 absolute top-0 right-0 z-10 text-2xl">
        <Authenticated>
          <UserButton afterSignOutUrl="/ai-town" />
        </Authenticated>

        <Unauthenticated>
          <LoginButton />
        </Unauthenticated>
      </div> */}

      <div className="w-full lg:h-screen min-h-screen relative isolate overflow-hidden lg:px-[10.5px] lg:pt-[9px] lg:pb-3 shadow-2xl flex flex-col justify-start">
        <h1 className="mx-auto text-4xl p-[9px] sm:text-7xl lg:text-7xl font-bold font-display leading-none tracking-wide game-title w-full text-left sm:text-center sm:w-auto">
          2D AI Sandbox
        </h1>

        <div className="max-w-xs md:max-w-xl lg:max-w-none mx-auto lg:text-xl my-[3px] text-center text-base sm:text-xl md:text-2xl text-white leading-tight shadow-solid">
          {cityName
            ? t(lang, 'app.subtitle.city', { city: cityName })
            : t(lang, 'app.subtitle.noCity')}
        </div>
        {/* <Unauthenticated>
            <div className="my-1.5 sm:my-0" />
            Log in to join the town
            <br className="block sm:hidden" /> and the conversation!
          </Unauthenticated> */}

        <Game />

        <footer className="justify-end bottom-0 left-0 w-full flex items-center mt-1 gap-3 py-2 flex-wrap pointer-events-none">
          <div className="mx-auto w-full max-w-[1684px] px-8 flex gap-4 flex-grow pointer-events-none">
            <FreezeButton />
            <MusicButton />
            <Button href="https://github.com/lobzik-88/2D-AI-Sandbox" imgUrl={starImg}>
              {t(lang, 'footer.star')}
            </Button>
            <InteractButton />
            <Button imgUrl={helpImg} onClick={() => setHelpModalOpen(true)}>
              {t(lang, 'footer.help')}
            </Button>
            <Button imgUrl={mapImg} onClick={() => setMapEditorOpen(true)} title={t(lang, 'footer.map.title')}>
              {t(lang, 'footer.map')}
            </Button>
            <LanguageToggle />
            <WorldMenuButton lang={lang} onClick={() => setWorldMenuOpen(true)} />
          </div>
        </footer>
        <WorldMenu
          lang={lang}
          open={worldMenuOpen}
          isAdmin={isAdmin}
          worldLanguage={worldLanguage}
          busy={worldMenuBusy}
          onClose={() => setWorldMenuOpen(false)}
          onWipe={() => void handleWipeWorld()}
          onExportContent={() => void handleExportContent()}
          onExportResults={() => void handleExportResults()}
        />
        <MapEditorModal open={mapEditorOpen} onClose={() => setMapEditorOpen(false)} />
        <LoginModal />
        <AccountBadge />
        <ToastContainer position="bottom-right" autoClose={2000} closeOnClick theme="dark" />
      </div>
    </main>
  );
}

function downloadTextFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    if (typeof error.data === 'string') return error.data;
    return error.data == null ? '' : String(error.data);
  }
  if (error instanceof Error) return error.message;
  return error == null ? '' : String(error);
}

const modalStyles = {
  overlay: {
    backgroundColor: 'rgb(0, 0, 0, 75%)',
    zIndex: 12,
  },
  content: {
    top: '50%',
    left: '50%',
    right: 'auto',
    bottom: 'auto',
    marginRight: '-50%',
    transform: 'translate(-50%, -50%)',
    maxWidth: '50%',

    border: '10px solid rgb(23, 20, 33)',
    borderRadius: '0',
    background: 'rgb(35, 38, 58)',
    color: 'white',
    fontFamily: '"Upheaval Pro", "sans-serif"',
  },
};
