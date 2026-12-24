// Icônes Lucide (licence ISC) rendues en chaîne SVG.
import {
  Upload, Plus, House, Trash2, User, LogOut, PenTool, Box, Scissors, Calculator, Download, MousePointer2, Square, DoorOpen,
  AppWindow, RectangleHorizontal, SquareDashed, Sparkles, Ruler, Undo2, Redo2, ZoomIn, ZoomOut, Maximize, Zap, Droplet,
  Building2, Rotate3d, Footprints, Camera, Waypoints, Eye, Pencil, Split, ArrowLeftRight, RefreshCw, Printer, FileBox, Save,
  X, ChevronDown, Check, BrickWall, Smartphone, Grid2x2, ScanLine, DraftingCompass, Cuboid, Spline, FileDown, Layers, Frame,
  FlipHorizontal2, Cloud, PencilRuler, EyeOff, Sofa, ReceiptEuro, Briefcase, PaintRoller, Hammer, ClipboardList,
  Mail, Link, Columns4, Columns2, Copy, Move, RotateCw, Microwave, ArrowDownToLine, MoveVertical, SquareDashedMousePointer, LayoutPanelLeft, Focus, TriangleAlert,
} from 'lucide'

type Node = [string, Record<string, string | number>][]
const ICONS: Record<string, Node> = {
  upload: Upload, plus: Plus, house: House, trash: Trash2, user: User, logout: LogOut, pen: PenTool, box: Box, scissors: Scissors,
  calc: Calculator, download: Download, pointer: MousePointer2, square: Square, door: DoorOpen, window: AppWindow, bay: RectangleHorizontal, claustra: Columns4,
  niche: SquareDashed, sparkles: Sparkles, ruler: Ruler, undo: Undo2, redo: Redo2, zoomIn: ZoomIn, zoomOut: ZoomOut, fit: Maximize,
  zap: Zap, drop: Droplet, building: Building2, orbit: Rotate3d, walk: Footprints, camera: Camera, network: Waypoints, eye: Eye,
  pencil: Pencil, split: Split, flip: ArrowLeftRight, refresh: RefreshCw, print: Printer, filebox: FileBox, save: Save, x: X,
  french: [['rect', { x: 4, y: 2, width: 16, height: 20, rx: 1 }], ['path', { d: 'M12 2v20' }], ['path', { d: 'M4 14h16' }], ['path', { d: 'M9.5 11v1' }]],
  chevron: ChevronDown, check: Check, wall: BrickWall, phone: Smartphone, grid: Grid2x2, scan: ScanLine, compass: DraftingCompass,
  cube: Cuboid, columns: Columns2, spline: Spline, filedown: FileDown, layers: Layers, frame: Frame, swap: FlipHorizontal2, cloud: Cloud, plan: PencilRuler, eyeOff: EyeOff, sofa: Sofa,
  receipt: ReceiptEuro, briefcase: Briefcase, roller: PaintRoller, hammer: Hammer, clipboard: ClipboardList, mail: Mail, link: Link, copy: Copy, move: Move, rotate: RotateCw, oven: Microwave, floor: ArrowDownToLine, updown: MoveVertical, multi: SquareDashedMousePointer, rooms: LayoutPanelLeft, focus: Focus, alert: TriangleAlert,
} as unknown as Record<string, Node>

export function ic(name: string, size = 18, cls = '') {
  const node = ICONS[name]
  if (!node) return ''
  const inner = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
}

/** Remplace les éléments <i data-ic="nom"> du document par leur icône. */
export function hydrateIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('i[data-ic]').forEach((el) => { el.outerHTML = ic(el.dataset.ic!, +(el.dataset.size || 18)) })
}
