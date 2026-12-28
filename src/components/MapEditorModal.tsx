import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactModal from 'react-modal';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { toast } from 'react-toastify';
import { api } from '../../convex/_generated/api';
import {
  DEFAULT_GROUND_TILE,
  LAYER_META,
  MAX_MAP_SIZE,
  MIN_MAP_SIZE,
  TILE_COUNT,
  TILE_DIM,
  TILESET_COLS,
  TILESET_URL,
  clampSize,
  cloneMapData,
  countTilesOutside,
  createBlankMapData,
  emptyLayer,
  isCellBlocked,
  paintTile,
  pickTileAt,
  resizeMapData,
  layerLabel,
  layerHint,
  type MapEditorData,
  type MapSprite,
  type TileLayer,
} from '../mapEditorUtils.ts';
import { t } from '../../convex/i18n';
import { useLocale } from '../locale';

import * as campfire from '../../data/animations/campfire.json';
import * as gentlesparkle from '../../data/animations/gentlesparkle.json';
import * as gentlewaterfall from '../../data/animations/gentlewaterfall.json';
import * as gentlesplash from '../../data/animations/gentlesplash.json';
import * as windmill from '../../data/animations/windmill.json';
import * as weaponShop from '../../data/animations/weapon_shop.json';
import * as tavern from '../../data/animations/tavern.json';
import * as fishRipple from '../../data/animations/fish_ripple.json';
import * as cottage from '../../data/animations/cottage.json';
import * as cottage1 from '../../data/animations/cottage_1.json';
import * as cottage2 from '../../data/animations/cottage_2.json';
import * as signpost from '../../data/animations/signpost.json';

const SPRITE_SHEETS: Record<string, { json: any; url: string }> = {
  'campfire.json': { json: campfire, url: '/ai-town/assets/spritesheets/campfire.png' },
  'gentlesparkle.json': { json: gentlesparkle, url: '/ai-town/assets/spritesheets/gentlesparkle32.png' },
  'gentlewaterfall.json': { json: gentlewaterfall, url: '/ai-town/assets/spritesheets/gentlewaterfall32.png' },
  'windmill.json': { json: windmill, url: '/ai-town/assets/spritesheets/windmill.png' },
  'gentlesplash.json': { json: gentlesplash, url: '/ai-town/assets/spritesheets/gentlewaterfall32.png' },
  'weapon_shop.json': { json: weaponShop, url: '/ai-town/assets/spritesheets/weapon_shop.png' },
  'tavern.json': { json: tavern, url: '/ai-town/assets/spritesheets/tavern.png' },
  'fish_ripple.json': { json: fishRipple, url: '/ai-town/assets/spritesheets/fish_ripple.png' },
  'cottage.json': { json: cottage, url: '/ai-town/assets/spritesheets/cottage.png' },
  'cottage_1.json': { json: cottage1, url: '/ai-town/assets/spritesheets/cottage_1.png' },
  'cottage_2.json': { json: cottage2, url: '/ai-town/assets/spritesheets/cottage_2.png' },
  'signpost.json': { json: signpost, url: '/ai-town/assets/spritesheets/signpost.png' },
};

const spriteImageCache = new Map<string, HTMLImageElement>();

function spriteDrawInfo(sp: MapSprite): { url: string; frame: { x: number; y: number; w: number; h: number } } | null {
  const cfg = SPRITE_SHEETS[sp.sheet];
  if (!cfg) return null;
  const frames = cfg.json?.frames ?? {};
  const animations = cfg.json?.animations ?? {};
  const animName = animations[sp.animation] ? sp.animation : Object.keys(animations)[0];
  const frameName = animName ? animations[animName]?.[0] : Object.keys(frames)[0];
  const frame = frameName ? frames[frameName]?.frame : undefined;
  if (
    !frame ||
    typeof frame.x !== 'number' ||
    typeof frame.y !== 'number' ||
    typeof frame.w !== 'number' ||
    typeof frame.h !== 'number'
  ) {
    return null;
  }
  return { url: cfg.url, frame };
}

type DraftSummary = {
  _id: string;
  name: string;
  width: number;
  height: number;
  updatedAt: number;
};

type Tool = 'brush' | 'eraser' | 'eyedropper';

function normalizeMapData(raw: any): MapEditorData {
  const width = clampSize(Number(raw?.width ?? 10));
  const height = clampSize(Number(raw?.height ?? 10));
  const normalizeLayer = (src: any, fallbackFill: number): TileLayer => {
    const next = emptyLayer(width, height, fallbackFill);
    if (!Array.isArray(src)) return next;
    for (let x = 0; x < width; x++) {
      const col = src[x];
      if (!Array.isArray(col)) continue;
      for (let y = 0; y < height; y++) {
        const v = col[y];
        if (typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < TILE_COUNT) {
          next[x][y] = v;
        }
      }
    }
    return next;
  };
  const normalizeLayers = (src: any, groundFirst: boolean): TileLayer[] => {
    const layers: TileLayer[] = [];
    for (let i = 0; i < 2; i++) {
      layers.push(normalizeLayer(Array.isArray(src) ? src[i] : null, groundFirst && i === 0 ? DEFAULT_GROUND_TILE : -1));
    }
    return layers;
  };
  return {
    width,
    height,
    bgTiles: normalizeLayers(raw?.bgTiles, true),
    objectTiles: normalizeLayers(raw?.objectTiles, false),
    animatedSprites: Array.isArray(raw?.animatedSprites)
      ? raw.animatedSprites
          .filter((s: any) => s && typeof s === 'object')
          .map((s: any) => ({
            x: Number(s.x) || 0,
            y: Number(s.y) || 0,
            w: Number(s.w) || TILE_DIM,
            h: Number(s.h) || TILE_DIM,
            layer: Number(s.layer) || 0,
            sheet: String(s.sheet ?? ''),
            animation: String(s.animation ?? ''),
          }))
      : [],
  };
}

function formatUpdatedAt(ms: number, lang: 'ru' | 'en'): string {
  try {
    return new Date(ms).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

const PALETTE_COLS = 8;
const PALETTE_SWATCH = 36;
const ALL_TILE_IDS = Array.from({ length: TILE_COUNT }, (_, i) => i);

export default function MapEditorModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lang = useLocale();
  const convex = useConvex();
  const draftsQuery = useQuery(api.mapDrafts.listMapDrafts, open ? {} : 'skip');
  const drafts = (draftsQuery ?? []) as DraftSummary[];
  const createDraft = useMutation(api.mapDrafts.createMapDraft);
  const updateDraft = useMutation(api.mapDrafts.updateMapDraft);
  const removeDraft = useMutation(api.mapDrafts.deleteMapDraft);

  const [mapData, setMapData] = useState<MapEditorData>(() => createBlankMapData());
  const mapDataRef = useRef(mapData);
  useEffect(() => {
    mapDataRef.current = mapData;
  }, [mapData]);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [activeLayer, setActiveLayer] = useState(0);
  const [tool, setTool] = useState<Tool>('brush');
  const [selectedTile, setSelectedTile] = useState(DEFAULT_GROUND_TILE);
  const [showGrid, setShowGrid] = useState(true);
  const [showBlocked, setShowBlocked] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [sizeW, setSizeW] = useState('10');
  const [sizeH, setSizeH] = useState('10');
  const [history, setHistory] = useState<MapEditorData[]>([]);
  const [future, setFuture] = useState<MapEditorData[]>([]);
  const [showDrafts, setShowDrafts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingCopy, setLoadingCopy] = useState(false);
  const [status, setStatus] = useState('');
  const [canvasTick, setCanvasTick] = useState(0);
  const [visibleTiles, setVisibleTiles] = useState<number[] | null>(null);
  const [includeEmptyTiles, setIncludeEmptyTiles] = useState(false);

  const tilesetImgRef = useRef<HTMLImageElement | null>(null);
  const [tilesetVersion, setTilesetVersion] = useState(0);
  const [spritesTick, setSpritesTick] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const lastCellRef = useRef<{ x: number; y: number } | null>(null);

  // Load the game tileset once.
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      tilesetImgRef.current = img;
      setTilesetVersion((v) => v + 1);
    };
    img.src = TILESET_URL;
  }, []);

  const confirmDiscard = useCallback(() => {
    return !dirty || window.confirm(t(lang, 'ui.editor.confirmDiscard'));
  }, [dirty, lang]);

  const resetToBlank = useCallback(() => {
    const data = createBlankMapData();
    setMapData(data);
    mapDataRef.current = data;
    setDraftId(null);
    setDraftName(null);
    setDirty(false);
    setActiveLayer(0);
    setTool('brush');
    setShowBlocked(false);
    setZoom(1);
    setSizeW(String(data.width));
    setSizeH(String(data.height));
    setHistory([]);
    setFuture([]);
    setShowDrafts(false);
    setStatus('');
    setCanvasTick((v) => v + 1);
  }, []);

  // Scan the tileset once after it loads and keep only tiles that actually have pixels.
  // The PNG has 404 fully transparent cells (e.g. #1372) which look like empty swatches.
  useEffect(() => {
    const img = tilesetImgRef.current;
    if (!img || img.naturalWidth === 0) return;
    try {
      const off = document.createElement('canvas');
      off.width = img.naturalWidth;
      off.height = img.naturalHeight;
      const octx = off.getContext('2d', { willReadFrequently: true });
      if (!octx) return;
      octx.drawImage(img, 0, 0);
      const data = octx.getImageData(0, 0, off.width, off.height).data;
      const cols = Math.floor(off.width / TILE_DIM);
      const rows = Math.floor(off.height / TILE_DIM);
      const visible: number[] = [];
      for (let id = 0; id < cols * rows; id++) {
        const sx = (id % cols) * TILE_DIM;
        const sy = Math.floor(id / cols) * TILE_DIM;
        let hasPixel = false;
        for (let y = 0; y < TILE_DIM && !hasPixel; y++) {
          for (let x = 0; x < TILE_DIM; x++) {
            const alpha = data[((sy + y) * off.width + (sx + x)) * 4 + 3];
            if (alpha !== 0) {
              hasPixel = true;
              break;
            }
          }
        }
        if (hasPixel) visible.push(id);
      }
      setVisibleTiles(visible);
    } catch {
      // If pixel inspection is blocked, fall back to showing every tile.
      setVisibleTiles(ALL_TILE_IDS);
    }
  }, [tilesetVersion]);

  const paletteTiles = useMemo(() => {
    if (includeEmptyTiles) return ALL_TILE_IDS;
    return visibleTiles ?? ALL_TILE_IDS;
  }, [includeEmptyTiles, visibleTiles]);

  const paletteRows = Math.max(1, Math.ceil(paletteTiles.length / PALETTE_COLS));

  // Every opening starts with a fresh 10×10 blank map; saved drafts are available in «Черновики…».
  useEffect(() => {
    if (open) {
      resetToBlank();
      setSelectedTile(DEFAULT_GROUND_TILE);
      setIncludeEmptyTiles(false);
    }
  }, [open, resetToBlank]);

  // Preload decorative sprites (present in copies of the current world).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    for (const sp of mapData.animatedSprites) {
      const cfg = SPRITE_SHEETS[sp.sheet];
      if (!cfg || spriteImageCache.has(cfg.url)) continue;
      const img = new Image();
      img.onload = () => {
        if (!cancelled) setSpritesTick((v) => v + 1);
      };
      img.src = cfg.url;
      spriteImageCache.set(cfg.url, img);
    }
    return () => {
      cancelled = true;
    };
  }, [open, mapData.animatedSprites]);

  // Draw map canvas.
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = mapData;
    canvas.width = width * TILE_DIM;
    canvas.height = height * TILE_DIM;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#221a2d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const tileset = tilesetImgRef.current;
    if (tileset) {
      const layers = [...mapData.bgTiles, ...mapData.objectTiles];
      for (const layer of layers) {
        for (let x = 0; x < width; x++) {
          const col = layer[x];
          if (!col) continue;
          for (let y = 0; y < height; y++) {
            const tile = col[y];
            if (tile === undefined || tile < 0) continue;
            const sx = (tile % TILESET_COLS) * TILE_DIM;
            const sy = Math.floor(tile / TILESET_COLS) * TILE_DIM;
            ctx.drawImage(tileset, sx, sy, TILE_DIM, TILE_DIM, x * TILE_DIM, y * TILE_DIM, TILE_DIM, TILE_DIM);
          }
        }
      }
    }

    if (mapData.animatedSprites.length > 0) {
      const sorted = [...mapData.animatedSprites].sort((a, b) => a.layer - b.layer);
      for (const sp of sorted) {
        const info = spriteDrawInfo(sp);
        if (!info) continue;
        const img = spriteImageCache.get(info.url);
        if (!img || !img.complete || img.naturalWidth === 0) continue;
        ctx.drawImage(img, info.frame.x, info.frame.y, info.frame.w, info.frame.h, sp.x, sp.y, sp.w, sp.h);
      }
    }

    if (showBlocked) {
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
          if (!isCellBlocked(mapData, x, y)) continue;
          ctx.fillStyle = 'rgba(255, 56, 56, 0.34)';
          ctx.fillRect(x * TILE_DIM, y * TILE_DIM, TILE_DIM, TILE_DIM);
          ctx.strokeStyle = 'rgba(255, 170, 170, 0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x * TILE_DIM + 0.5, y * TILE_DIM + 0.5);
          ctx.lineTo((x + 1) * TILE_DIM - 0.5, (y + 1) * TILE_DIM - 0.5);
          ctx.stroke();
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= width; x++) {
        const px = x * TILE_DIM + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, canvas.height);
      }
      for (let y = 0; y <= height; y++) {
        const py = y * TILE_DIM + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(canvas.width, py);
      }
      ctx.stroke();
    }
  }, [open, mapData, showGrid, showBlocked, tilesetVersion, spritesTick]);

  // Draw palette + selected tile preview.
  useEffect(() => {
    if (!open) return;
    const canvas = paletteRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = PALETTE_COLS * PALETTE_SWATCH;
    canvas.height = paletteRows * PALETTE_SWATCH;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#181425';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const tileset = tilesetImgRef.current;
    if (tileset) {
      for (let i = 0; i < paletteTiles.length; i++) {
        const id = paletteTiles[i];
        const sx = (id % TILESET_COLS) * TILE_DIM;
        const sy = Math.floor(id / TILESET_COLS) * TILE_DIM;
        const dx = (i % PALETTE_COLS) * PALETTE_SWATCH;
        const dy = Math.floor(i / PALETTE_COLS) * PALETTE_SWATCH;
        ctx.drawImage(tileset, sx, sy, TILE_DIM, TILE_DIM, dx, dy, PALETTE_SWATCH, PALETTE_SWATCH);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      for (let i = 0; i < paletteTiles.length; i++) {
        const dx = (i % PALETTE_COLS) * PALETTE_SWATCH;
        const dy = Math.floor(i / PALETTE_COLS) * PALETTE_SWATCH;
        ctx.strokeRect(dx + 0.5, dy + 0.5, PALETTE_SWATCH - 1, PALETTE_SWATCH - 1);
      }
    }
    const selectedIndex = paletteTiles.indexOf(selectedTile);
    if (selectedIndex >= 0) {
      const dx = (selectedIndex % PALETTE_COLS) * PALETTE_SWATCH;
      const dy = Math.floor(selectedIndex / PALETTE_COLS) * PALETTE_SWATCH;
      ctx.strokeStyle = '#ffd54a';
      ctx.lineWidth = 3;
      ctx.strokeRect(dx + 1.5, dy + 1.5, PALETTE_SWATCH - 3, PALETTE_SWATCH - 3);
    }
  }, [open, selectedTile, tilesetVersion, canvasTick, paletteTiles, paletteRows]);

  useEffect(() => {
    if (!open) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const S = 48;
    canvas.width = S;
    canvas.height = S;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#221a2d';
    ctx.fillRect(0, 0, S, S);
    const tileset = tilesetImgRef.current;
    if (tileset && selectedTile >= 0 && selectedTile < TILE_COUNT) {
      const sx = (selectedTile % TILESET_COLS) * TILE_DIM;
      const sy = Math.floor(selectedTile / TILESET_COLS) * TILE_DIM;
      ctx.drawImage(tileset, sx, sy, TILE_DIM, TILE_DIM, 0, 0, S, S);
    }
  }, [open, selectedTile, tilesetVersion, canvasTick]);

  const pushHistory = useCallback(() => {
    setHistory((h) => [...h.slice(-39), cloneMapData(mapDataRef.current)]);
    setFuture([]);
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setFuture((f) => [cloneMapData(mapDataRef.current), ...f.slice(0, 39)]);
      setMapData(prev);
      mapDataRef.current = prev;
      setDirty(true);
      return h.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-39), cloneMapData(mapDataRef.current)]);
      setMapData(next);
      mapDataRef.current = next;
      setDirty(true);
      return f.slice(1);
    });
  }, []);

  const paintCurrentCell = useCallback(
    (x: number, y: number) => {
      const value = tool === 'eraser' ? -1 : selectedTile;
      setMapData((prev) => {
        const next = paintTile(prev, activeLayer, x, y, value);
        mapDataRef.current = next;
        return next;
      });
      setDirty(true);
    },
    [activeLayer, selectedTile, tool],
  );

  const cellFromEvent = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const data = mapDataRef.current;
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * data.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * data.height);
    if (x < 0 || y < 0 || x >= data.width || y >= data.height) return null;
    return { x, y };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const cell = cellFromEvent(e);
    if (!cell) return;
    if (tool === 'eyedropper') {
      const picked = pickTileAt(mapDataRef.current, cell.x, cell.y);
      if (picked) {
        setActiveLayer(picked.layerIndex);
        setSelectedTile(picked.tile);
        setTool('brush');
        if (visibleTiles && !visibleTiles.includes(picked.tile)) {
          setIncludeEmptyTiles(true);
        }
        setStatus(t(lang, 'ui.editor.status.eyedropper', { layer: layerLabel(picked.layerIndex, lang), tile: picked.tile }));
      }
      return;
    }
    pushHistory();
    paintingRef.current = true;
    lastCellRef.current = cell;
    paintCurrentCell(cell.x, cell.y);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current) return;
    const cell = cellFromEvent(e);
    if (!cell) return;
    const last = lastCellRef.current;
    if (last && last.x === cell.x && last.y === cell.y) return;
    lastCellRef.current = cell;
    paintCurrentCell(cell.x, cell.y);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    paintingRef.current = false;
    lastCellRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
  };

  const handlePaletteClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = paletteRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * PALETTE_COLS);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * paletteRows);
    const id = paletteTiles[row * PALETTE_COLS + col];
    if (id !== undefined) {
      setSelectedTile(id);
      if (tool === 'eraser') setTool('brush');
      setStatus(t(lang, 'ui.editor.status.tileSelected', { id }));
    }
  };

  const applyResize = () => {
    const rawW = Number(sizeW);
    const rawH = Number(sizeH);
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH)) {
      toast.error(t(lang, 'ui.editor.errSizeNumber', { min: MIN_MAP_SIZE, max: MAX_MAP_SIZE }));
      return;
    }
    const w = clampSize(rawW);
    const h = clampSize(rawH);
    setSizeW(String(w));
    setSizeH(String(h));
    if (w === mapData.width && h === mapData.height) return;
    if (w < mapData.width || h < mapData.height) {
      const outside = countTilesOutside(mapData, w, h);
      if (
        outside > 0 &&
        !window.confirm(t(lang, 'ui.editor.confirmResize', { n: outside }))
      ) {
        setSizeW(String(mapData.width));
        setSizeH(String(mapData.height));
        return;
      }
    }
    pushHistory();
    const next = resizeMapData(mapDataRef.current, w, h);
    setMapData(next);
    mapDataRef.current = next;
    setDirty(true);
    setStatus(t(lang, 'ui.editor.status.size', { w, h }));
  };

  const handleNewBlank = () => {
    if (!confirmDiscard()) return;
    resetToBlank();
  };

  const handleCopyWorld = async () => {
    if (!confirmDiscard()) return;
    setLoadingCopy(true);
    try {
      const src: any = await convex.query(api.mapDrafts.currentMapForDraft, {});
      if (!src) {
        toast.error(t(lang, 'ui.editor.errNoWorldMap'));
        return;
      }
      const data = normalizeMapData(src);
      setMapData(data);
      mapDataRef.current = data;
      setDraftId(null);
      setDraftName(null);
      setDirty(true);
      setActiveLayer(0);
      setShowBlocked(false);
      setZoom(data.width > 30 || data.height > 30 ? 0.5 : 1);
      setSizeW(String(data.width));
      setSizeH(String(data.height));
      setHistory([]);
      setFuture([]);
      setShowDrafts(false);
      setStatus(t(lang, 'ui.editor.status.copiedWorld'));
    } catch (e) {
      toast.error(t(lang, 'ui.editor.errLoadWorld', { err: e instanceof Error ? e.message : String(e) }));
    } finally {
      setLoadingCopy(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    const data = mapDataRef.current;
    setSaving(true);
    try {
      if (draftId) {
        const res = await updateDraft({
          id: draftId as any,
          width: data.width,
          height: data.height,
          bgTiles: data.bgTiles,
          objectTiles: data.objectTiles,
          animatedSprites: data.animatedSprites,
          lang,
        });
        setDraftName(res.name);
        setStatus(t(lang, 'ui.editor.status.savedName', { name: res.name }));
      } else {
        const res = await createDraft({
          width: data.width,
          height: data.height,
          bgTiles: data.bgTiles,
          objectTiles: data.objectTiles,
          animatedSprites: data.animatedSprites,
          lang,
        });
        setDraftId(res.id);
        setDraftName(res.name);
        setStatus(t(lang, 'ui.editor.status.savedAs', { name: res.name }));
      }
      setDirty(false);
      toast.success(t(lang, 'ui.editor.toast.saved'));
    } catch (e) {
      toast.error(t(lang, 'ui.editor.errSave', { err: e instanceof Error ? e.message : String(e) }));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDraft = async (id: string) => {
    if (!confirmDiscard()) return;
    try {
      const doc: any = await convex.query(api.mapDrafts.getMapDraft, { id: id as any });
      if (!doc) {
        toast.error(t(lang, 'ui.editor.errDraftNotFound'));
        return;
      }
      const data = normalizeMapData(doc);
      setMapData(data);
      mapDataRef.current = data;
      setDraftId(doc._id);
      setDraftName(doc.name);
      setDirty(false);
      setActiveLayer(0);
      setTool('brush');
      setZoom(data.width > 30 || data.height > 30 ? 0.5 : 1);
      setSizeW(String(data.width));
      setSizeH(String(data.height));
      setHistory([]);
      setFuture([]);
      setShowDrafts(false);
      setStatus(t(lang, 'ui.editor.status.opened', { name: doc.name }));
    } catch (e) {
      toast.error(t(lang, 'ui.editor.errOpenDraft', { err: e instanceof Error ? e.message : String(e) }));
    }
  };

  const handleDeleteDraft = async (draft: DraftSummary) => {
    if (!window.confirm(t(lang, 'ui.editor.confirmDeleteDraft', { name: draft.name }))) return;
    try {
      await removeDraft({ id: draft._id as any });
      if (draftId === draft._id) {
        setDraftId(null);
        setDraftName(null);
        setDirty(true);
      }
      toast.success(t(lang, 'ui.editor.toast.deleted'));
    } catch (e) {
      toast.error(t(lang, 'ui.editor.errDelete', { err: e instanceof Error ? e.message : String(e) }));
    }
  };

  const handleClose = () => {
    if (!confirmDiscard()) return;
    onClose();
  };

  const canvasCssWidth = mapData.width * TILE_DIM * zoom;
  const canvasCssHeight = mapData.height * TILE_DIM * zoom;
  const toolCursor = tool === 'eyedropper' ? 'copy' : tool === 'eraser' ? 'cell' : 'crosshair';

  const draftList = (
    <div className="flex h-full flex-col">
      <div className="p-4 border-b border-brown-700 flex items-center gap-3">
        <h3 className="text-2xl font-display text-brown-200">{t(lang, 'ui.editor.drafts')}</h3>
        <span className="text-brown-300 text-sm">{t(lang, 'ui.editor.draftsNote')}</span>
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-2">
        {drafts.length === 0 && <div className="text-brown-300">{t(lang, 'ui.editor.noDrafts')}</div>}
        {drafts.map((d) => (
          <div
            key={d._id}
            className="flex items-center gap-3 justify-between bg-brown-800 border border-brown-700 rounded px-3 py-2"
          >
            <div>
              <div className="font-bold text-brown-100">{d.name}</div>
              <div className="text-xs text-brown-300">
                {t(lang, 'ui.editor.draftMeta', { w: d.width, h: d.height, time: formatUpdatedAt(d.updatedAt, lang) })}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                className="px-3 py-1 rounded bg-clay-700 hover:bg-clay-500 text-white text-sm"
                onClick={() => handleOpenDraft(d._id)}
              >
                {t(lang, 'ui.editor.open')}
              </button>
              <button
                className="px-3 py-1 rounded bg-red-800 hover:bg-red-700 text-white text-sm"
                onClick={() => handleDeleteDraft(d)}
              >
                {t(lang, 'ui.editor.delete')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <ReactModal
      isOpen={open}
      onRequestClose={handleClose}
      ariaHideApp={false}
      contentLabel={t(lang, 'ui.editor.titleAria')}
      style={{
        overlay: { backgroundColor: 'rgba(0,0,0,0.82)', zIndex: 60 },
        content: {
          top: '2vh',
          left: '1.5vw',
          right: '1.5vw',
          bottom: '2vh',
          padding: 0,
          border: '3px solid #743F39',
          borderRadius: 6,
          background: '#181425',
          color: '#fff',
          overflow: 'hidden',
        },
      }}
    >
      <div className="flex h-full min-h-0 flex-col bg-brown-900 text-brown-100">
        {/* Header */}
        <div className="flex items-center gap-2 flex-wrap border-b border-brown-700 bg-brown-800 px-3 py-2">
          <div className="text-xl font-display text-brown-200 mr-2">{t(lang, 'ui.editor.titleShort')}</div>
          <div className="text-sm text-brown-300 mr-auto">
            {draftName ? t(lang, 'ui.editor.currentDraft', { name: draftName }) : t(lang, 'ui.editor.newDraft')}
            {dirty ? t(lang, 'ui.editor.unsaved') : ''}
          </div>
          <button
            className="px-3 py-1 rounded bg-clay-700 hover:bg-clay-500 disabled:opacity-50 text-sm"
            onClick={handleNewBlank}
            title={t(lang, 'ui.editor.newMapTitle')}
          >
            {t(lang, 'ui.editor.newMap')}
          </button>
          <button
            className="px-3 py-1 rounded bg-clay-700 hover:bg-clay-500 disabled:opacity-50 text-sm"
            onClick={handleCopyWorld}
            disabled={loadingCopy}
            title={t(lang, 'ui.editor.copyWorldTitle')}
          >
            {loadingCopy ? t(lang, 'ui.editor.loading') : t(lang, 'ui.editor.copyWorld')}
          </button>
          <button
            className="px-3 py-1 rounded bg-clay-700 hover:bg-clay-500 text-sm"
            onClick={() => setShowDrafts((v) => !v)}
          >
            {showDrafts
              ? t(lang, 'ui.editor.backToDrawing')
              : drafts.length
                ? t(lang, 'ui.editor.draftsWithCount', { n: drafts.length })
                : t(lang, 'ui.editor.draftsEllipsis')}
          </button>
          <button
            className="px-3 py-1 rounded bg-green-800 hover:bg-green-700 disabled:opacity-50 text-sm font-bold"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? t(lang, 'ui.editor.saving') : t(lang, 'ui.editor.saveDraft')}
          </button>
          <button
            className="px-3 py-1 rounded bg-brown-700 hover:bg-brown-600 text-lg leading-none"
            onClick={handleClose}
            title={t(lang, 'ui.common.close')}
          >
            ×
          </button>
        </div>

        {showDrafts ? (
          draftList
        ) : (
          <>
            <div className="flex flex-1 min-h-0">
              {/* Left toolbar */}
              <div className="w-40 shrink-0 border-r border-brown-700 bg-brown-800 p-2 flex flex-col gap-2">
                <div className="text-xs text-brown-300 uppercase tracking-wide">{t(lang, 'ui.editor.tools')}</div>
                {(
                  [
                    ['brush', t(lang, 'ui.editor.tool.brush')],
                    ['eraser', t(lang, 'ui.editor.tool.eraser')],
                    ['eyedropper', t(lang, 'ui.editor.tool.eyedropper')],
                  ] as [Tool, string][]
                ).map(([t, label]) => (
                  <button
                    key={t}
                    className={`px-2 py-1.5 rounded text-sm text-left border ${
                      tool === t
                        ? 'bg-clay-500 border-yellow-400 text-white'
                        : 'bg-clay-700 border-clay-900 hover:bg-clay-500'
                    }`}
                    onClick={() => setTool(t)}
                  >
                    {label}
                  </button>
                ))}
                <div className="text-xs text-brown-300 mt-2">
                  {t(lang, 'ui.editor.toolHint')}
                </div>
                <button
                  className="px-2 py-1.5 rounded text-sm bg-brown-700 hover:bg-brown-600 disabled:opacity-40"
                  onClick={undo}
                  disabled={history.length === 0}
                >
                  {t(lang, 'ui.editor.undo')}
                </button>
                <button
                  className="px-2 py-1.5 rounded text-sm bg-brown-700 hover:bg-brown-600 disabled:opacity-40"
                  onClick={redo}
                  disabled={future.length === 0}
                >
                  {t(lang, 'ui.editor.redo')}
                </button>
                <label className="flex items-center gap-2 text-sm mt-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showGrid}
                    onChange={(e) => setShowGrid(e.target.checked)}
                  />
                  {t(lang, 'ui.editor.grid')}
                </label>
                <div className="mt-2 text-xs text-brown-300">{t(lang, 'ui.editor.zoom')}</div>
                <div className="flex items-center gap-1">
                  <button
                    className="px-2 py-1 rounded bg-brown-700 hover:bg-brown-600 text-sm"
                    onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 100) / 100))}
                  >
                    −
                  </button>
                  <span className="text-xs w-12 text-center">{Math.round(zoom * 100)}%</span>
                  <button
                    className="px-2 py-1 rounded bg-brown-700 hover:bg-brown-600 text-sm"
                    onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.25) * 100) / 100))}
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Canvas */}
              <div className="flex-1 min-w-0 overflow-auto bg-brown-900 p-4">
                <div className="mx-auto w-fit">
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    style={{
                      width: `${canvasCssWidth}px`,
                      height: `${canvasCssHeight}px`,
                      imageRendering: 'pixelated',
                      touchAction: 'none',
                      cursor: toolCursor,
                      display: 'block',
                      boxShadow: '0 0 0 1px #743F39',
                    }}
                  />
                </div>
              </div>

              {/* Palette */}
              <div className="w-80 shrink-0 border-l border-brown-700 bg-brown-800 flex flex-col min-h-0">
                <div className="p-2 border-b border-brown-700 flex items-center gap-3">
                  <canvas
                    ref={previewRef}
                    style={{ width: 48, height: 48, imageRendering: 'pixelated' }}
                  />
                  <div>
                    <div className="text-lg font-display text-brown-200">{t(lang, 'ui.editor.palette')}</div>
                    <div className="text-xs text-brown-300">
                      {t(lang, 'ui.editor.selectedTile', { id: selectedTile })}
                      {visibleTiles ? t(lang, 'ui.editor.visibleCount', { n: visibleTiles.length, total: TILE_COUNT }) : ''}
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-brown-300 cursor-pointer mt-1">
                      <input
                        type="checkbox"
                        checked={includeEmptyTiles}
                        onChange={(e) => setIncludeEmptyTiles(e.target.checked)}
                      />
                      {t(lang, 'ui.editor.emptyTiles')}
                    </label>
                  </div>
                </div>
                <div className="flex-1 overflow-auto p-2">
                  <canvas
                    ref={paletteRef}
                    onClick={handlePaletteClick}
                    style={{ imageRendering: 'pixelated', cursor: 'pointer', display: 'block' }}
                  />
                </div>
              </div>
            </div>

            {/* Footer: layers, collision, size */}
            <div className="border-t border-brown-700 bg-brown-800 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-brown-300 mr-1">{t(lang, 'ui.editor.layer')}</span>
                {LAYER_META.map((meta, idx) => (
                  <button
                    key={meta.label}
                    className={`px-2 py-1 rounded border text-xs ${
                      activeLayer === idx
                        ? 'bg-clay-500 border-yellow-400 text-white'
                        : 'bg-clay-700 border-clay-900 hover:bg-clay-500'
                    }`}
                    onClick={() => setActiveLayer(idx)}
                    title={layerHint(idx, lang)}
                  >
                    {idx} {layerLabel(idx, lang)}
                    {meta.blocked ? ' ⛔' : ''}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBlocked}
                  onChange={(e) => setShowBlocked(e.target.checked)}
                />
                {t(lang, 'ui.editor.showBlocked')}
              </label>

              <div className="flex items-center gap-1">
                <span className="text-brown-300">{t(lang, 'ui.editor.size')}</span>
                <input
                  type="number"
                  min={MIN_MAP_SIZE}
                  max={MAX_MAP_SIZE}
                  value={sizeW}
                  onChange={(e) => setSizeW(e.target.value)}
                  className="w-14 px-1 py-0.5 rounded bg-brown-900 border border-brown-600 text-white text-sm"
                />
                <span>×</span>
                <input
                  type="number"
                  min={MIN_MAP_SIZE}
                  max={MAX_MAP_SIZE}
                  value={sizeH}
                  onChange={(e) => setSizeH(e.target.value)}
                  className="w-14 px-1 py-0.5 rounded bg-brown-900 border border-brown-600 text-white text-sm"
                />
                <span className="text-brown-300">{t(lang, 'ui.editor.tiles')}</span>
                <button
                  className="ml-1 px-2 py-1 rounded bg-clay-700 hover:bg-clay-500 text-xs"
                  onClick={applyResize}
                >
                  {t(lang, 'ui.editor.resize')}
                </button>
              </div>

              {status && <span className="text-brown-300 text-xs ml-auto">{status}</span>}
            </div>
          </>
        )}
      </div>
    </ReactModal>
  );
}
