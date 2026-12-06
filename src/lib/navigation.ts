import {
  CalendarDays,
  CalendarCheck,
  ChartNoAxesCombined,
  ClipboardList,
  House,
  Layers3,
  MessagesSquare,
  Settings,
  Users,
  WalletCards,
} from 'lucide-react';

export const navigation = [
  { path: '/dashboard', title: 'Dashboard', mobile: 'Home', icon: House },
  { path: '/students', title: 'Students', mobile: 'Students', icon: Users },
  { path: '/batches', title: 'Batches', icon: Layers3 },
  { path: '/fees', title: 'Fees', mobile: 'Fees', icon: WalletCards },
  { path: '/attendance', title: 'Attendance', mobile: 'Attendance', icon: CalendarCheck },
  { path: '/calendar', title: 'Calendar', icon: CalendarDays },
  { path: '/exams', title: 'Exams', icon: ClipboardList },
  { path: '/communications', title: 'Communication', icon: MessagesSquare },
  { path: '/reports', title: 'Reports', icon: ChartNoAxesCombined },
  { path: '/settings', title: 'Settings', icon: Settings },
] as const;

export function getSection(slug: string) {
  return navigation.find(({ path }) => path === '/' + slug && path !== '/dashboard');
}
