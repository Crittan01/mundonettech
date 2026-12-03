import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CreditCard,
  ExternalLink,
  FileText,
  Filter,
  FolderTree,
  Gift,
  GitBranch,
  GraduationCap,
  Handshake,
  Headset,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Mail,
  Megaphone,
  Package,
  Plug,
  Receipt,
  RotateCcw,
  ScrollText,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Ticket,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

const moduleIconByHref: Readonly<Record<string, LucideIcon>> = {
  "/admin": LayoutDashboard,
  "/admin/hoy": Inbox,
  "/admin/notificaciones": Bell,
  "/admin/pedidos": ShoppingBag,
  "/admin/venta-asistida": Handshake,
  "/admin/b2b": Building2,
  "/admin/crm": Users,
  "/admin/soporte": Headset,
  "/admin/retractos": RotateCcw,
  "/admin/garantias": ShieldCheck,
  "/admin/resenas": Star,
  "/admin/catalogo": Package,
  "/admin/inventario": Boxes,
  "/admin/categorias": FolderTree,
  "/admin/cupones": Ticket,
  "/admin/mayorista": Layers,
  "/admin/paquetes": Gift,
  "/admin/fidelizacion": Award,
  "/admin/newsletter": Mail,
  "/admin/segmentos": Filter,
  "/admin/lifecycle": Workflow,
  "/admin/carritos-abandonados": ShoppingCart,
  "/admin/comunicaciones": Send,
  "/admin/logistica": Truck,
  "/admin/canales": Store,
  "/admin/finanzas": TrendingUp,
  "/admin/pagos": CreditCard,
  "/admin/facturacion": Receipt,
  "/admin/analitica-rfm": BarChart3,
  "/admin/paginas": FileText,
  "/admin/medios": ImageIcon,
  "/admin/redirecciones": GitBranch,
  "/admin/configuracion": Settings,
  "/admin/integraciones": Plug,
  "/admin/usuarios": UserCog,
  "/admin/seguridad": KeyRound,
  "/admin/auditoria": ScrollText,
  "/admin/salud": Activity,
  "/admin/ayuda": GraduationCap,
  "/": ExternalLink,
};

export function getAdminModuleIcon(href: string): LucideIcon {
  return moduleIconByHref[href] ?? LayoutGrid;
}

export function AdminModuleIcon({
  href,
  className = "size-4 shrink-0",
}: {
  readonly href: string;
  readonly className?: string | undefined;
}) {
  const iconProps = { className, strokeWidth: 1.9, "aria-hidden": true as const };
  switch (href) {
    case "/admin":
      return <LayoutDashboard {...iconProps} />;
    case "/admin/hoy":
      return <Inbox {...iconProps} />;
    case "/admin/notificaciones":
      return <Bell {...iconProps} />;
    case "/admin/pedidos":
      return <ShoppingBag {...iconProps} />;
    case "/admin/venta-asistida":
      return <Handshake {...iconProps} />;
    case "/admin/b2b":
      return <Building2 {...iconProps} />;
    case "/admin/crm":
      return <Users {...iconProps} />;
    case "/admin/soporte":
      return <Headset {...iconProps} />;
    case "/admin/retractos":
      return <RotateCcw {...iconProps} />;
    case "/admin/garantias":
      return <ShieldCheck {...iconProps} />;
    case "/admin/resenas":
      return <Star {...iconProps} />;
    case "/admin/catalogo":
      return <Package {...iconProps} />;
    case "/admin/inventario":
      return <Boxes {...iconProps} />;
    case "/admin/categorias":
      return <FolderTree {...iconProps} />;
    case "/admin/cupones":
      return <Ticket {...iconProps} />;
    case "/admin/mayorista":
      return <Layers {...iconProps} />;
    case "/admin/paquetes":
      return <Gift {...iconProps} />;
    case "/admin/fidelizacion":
      return <Award {...iconProps} />;
    case "/admin/newsletter":
      return <Mail {...iconProps} />;
    case "/admin/segmentos":
      return <Filter {...iconProps} />;
    case "/admin/lifecycle":
      return <Workflow {...iconProps} />;
    case "/admin/carritos-abandonados":
      return <ShoppingCart {...iconProps} />;
    case "/admin/comunicaciones":
      return <Send {...iconProps} />;
    case "/admin/logistica":
      return <Truck {...iconProps} />;
    case "/admin/canales":
      return <Store {...iconProps} />;
    case "/admin/finanzas":
      return <TrendingUp {...iconProps} />;
    case "/admin/pagos":
      return <CreditCard {...iconProps} />;
    case "/admin/facturacion":
      return <Receipt {...iconProps} />;
    case "/admin/analitica-rfm":
      return <BarChart3 {...iconProps} />;
    case "/admin/paginas":
      return <FileText {...iconProps} />;
    case "/admin/medios":
      return <ImageIcon {...iconProps} />;
    case "/admin/redirecciones":
      return <GitBranch {...iconProps} />;
    case "/admin/configuracion":
      return <Settings {...iconProps} />;
    case "/admin/integraciones":
      return <Plug {...iconProps} />;
    case "/admin/usuarios":
      return <UserCog {...iconProps} />;
    case "/admin/seguridad":
      return <KeyRound {...iconProps} />;
    case "/admin/auditoria":
      return <ScrollText {...iconProps} />;
    case "/admin/salud":
      return <Activity {...iconProps} />;
    case "/admin/ayuda":
      return <GraduationCap {...iconProps} />;
    case "/":
      return <ExternalLink {...iconProps} />;
    default:
      return <LayoutGrid {...iconProps} />;
  }
}

export function AdminGroupIcon({
  groupId,
  className = "size-4 shrink-0",
}: {
  readonly groupId: string;
  readonly className?: string | undefined;
}) {
  const iconProps = { className, strokeWidth: 1.9, "aria-hidden": true as const };
  switch (groupId) {
    case "ventas":
      return <ShoppingBag {...iconProps} />;
    case "servicio":
      return <Headset {...iconProps} />;
    case "catalogo":
      return <Package {...iconProps} />;
    case "promociones":
      return <Ticket {...iconProps} />;
    case "marketing":
      return <Megaphone {...iconProps} />;
    case "logistica":
      return <Truck {...iconProps} />;
    case "finanzas":
      return <TrendingUp {...iconProps} />;
    case "contenido":
      return <FileText {...iconProps} />;
    case "sistema":
      return <Shield {...iconProps} />;
    default:
      return <LayoutGrid {...iconProps} />;
  }
}
