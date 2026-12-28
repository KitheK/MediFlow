import {
  Archive, Bed, Building2, Calendar, CalendarClock, CalendarPlus, CalendarRange, CalendarX, ChartColumn,
  Check, ChevronRight, CircleCheck, ClipboardCheck, Clock, Eye, FileText, HeartPulse, House,
  LayoutDashboard, LogOut, MessageCircle, Microscope, Pencil, Plus, RotateCcw, Search, Settings, Smile,
  Stethoscope, Ticket, TriangleAlert, User, Users, Wallet, X,
} from 'lucide-react';

export const iconTable = {
  dashboard: LayoutDashboard,
  patients: Users,
  appointments: Calendar,
  careDecisions: ClipboardCheck,
  staff: Stethoscope,
  departments: Building2,
  beds: Bed,
  equipment: Microscope,
  analytics: ChartColumn,
  settings: Settings,
  home: House,
  record: FileText,
  person: User,
  add: Plus,
  edit: Pencil,
  archive: Archive,
  search: Search,
  open: ChevronRight,
  accept: Check,
  decline: X,
  ask: MessageCircle,
  requestVisit: CalendarPlus,
  moveVisit: CalendarClock,
  cancelVisit: CalendarX,
  signInCode: Ticket,
  showPassword: Eye,
  signOut: LogOut,
  lengthOfStay: CalendarRange,
  readmitted: RotateCcw,
  recovery: HeartPulse,
  satisfaction: Smile,
  finances: Wallet,
  waiting: Clock,
  done: CircleCheck,
  warning: TriangleAlert,
} as const;

export type IconName = keyof typeof iconTable;

type IconProps = { name: IconName; label?: string; size?: number };

export function Icon({ name, label, size = 20 }: IconProps) {
  const Shape = iconTable[name];
  if (label) {
    return <Shape role="img" aria-label={label} size={size} style={{ flex: 'none' }} />;
  }
  return <Shape aria-hidden="true" size={size} style={{ flex: 'none' }} />;
}
