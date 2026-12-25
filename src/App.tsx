import Game from './components/Game.tsx';

import { ToastContainer } from 'react-toastify';
import starImg from '../assets/star.svg';
import helpImg from '../assets/help.svg';
import mapImg from '../assets/map.svg';
import MapEditorModal from './components/MapEditorModal.tsx';
// import { UserButton } from '@clerk/clerk-react';
// import { Authenticated, Unauthenticated } from 'convex/react';
// import LoginButton from './components/buttons/LoginButton.tsx';
import { useState } from 'react';
import ReactModal from 'react-modal';
import MusicButton from './components/buttons/MusicButton.tsx';
import Button from './components/buttons/Button.tsx';
import InteractButton from './components/buttons/InteractButton.tsx';
import FreezeButton from './components/FreezeButton.tsx';
import LoginModal from './components/LoginModal.tsx';
import AccountBadge from './components/AccountBadge.tsx';
import { MAX_HUMAN_PLAYERS } from '../convex/constants.ts';
import { useQuery } from 'convex/react';
import { api } from '../convex/_generated/api';
export default function Home() {
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [mapEditorOpen, setMapEditorOpen] = useState(false);
  const worldId = useQuery(api.world.defaultWorldStatus)?.worldId;
  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const cityName = worldState?.world?.cityName?.trim() || null;
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-between font-body game-background">
      <ReactModal
        isOpen={helpModalOpen}
        onRequestClose={() => setHelpModalOpen(false)}
        style={modalStyles}
        contentLabel="Help modal"
        ariaHideApp={false}
      >
        <div className="font-body">
          <h1 className="text-center text-6xl font-bold font-display game-title">Справка</h1>
          <p>
            Добро пожаловать в 2D AI Sandbox. Здесь можно <i>наблюдать</i> или <i>участвовать</i>.
          </p>
          <h2 className="text-4xl mt-4">Наблюдение</h2>
          <p>
            Кликай и тяни, чтобы двигаться по городку; колесо — зум. Клик по персонажу — история его чата.
          </p>
          <h2 className="text-4xl mt-4">Участие</h2>
          <p>
            Войди по логину (4+ символа) и PIN (4 цифры) в окне входа — прогресс (инвентарь,
            золото, рецепты) сохраняется за логином. Потом нажми «Войти» — твой персонаж
            появится на карте (под ним подсвеченный круг).
          </p>
          <p className="text-2xl mt-2">Управление:</p>
          <p className="mt-4">Клик по карте — идти в эту точку.</p>
          <p className="mt-4">
            Чтобы заговорить с персонажем, кликни по нему и нажми «Начать разговор» — он подойдёт. Когда он рядом, разговор начнётся и можно писать. Выйти можно кнопкой «Выйти из разговора». Персонажи тоже могут предложить разговор — в панели появится кнопка «Принять».
          </p>
          <p className="mt-4">
            Одновременно в городке может быть до {MAX_HUMAN_PLAYERS} человек. Если не двигаться пять минут, тебя уберут из симуляции.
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
            ? `Город ${cityName}, где живут и общаются ИИ-персонажи.`
            : 'Город, где живут и общаются ИИ-персонажи.'}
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
              Звезда
            </Button>
            <InteractButton />
            <Button imgUrl={helpImg} onClick={() => setHelpModalOpen(true)}>
              Справка
            </Button>
            <Button imgUrl={mapImg} onClick={() => setMapEditorOpen(true)} title="Рисовать карту">
              Карта
            </Button>
          </div>
        </footer>
        <MapEditorModal open={mapEditorOpen} onClose={() => setMapEditorOpen(false)} />
        <LoginModal />
        <AccountBadge />
        <ToastContainer position="bottom-right" autoClose={2000} closeOnClick theme="dark" />
      </div>
    </main>
  );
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
