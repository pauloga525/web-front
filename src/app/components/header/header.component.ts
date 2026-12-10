import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { Subject } from 'rxjs';
import { filter, takeUntil } from 'rxjs/operators';
import { SuppressImageWarningDirective } from '../../directives/suppress-image-warning.directive';
import { ConfiguracionPublicaService } from '../../services/configuracion-publica.service';
import { WebsocketService } from '../../services/websocket.service';

interface NavSubItem {
  label: string;
  routerLink: string;
}

interface NavItem {
  label: string;
  routerLink: string;
  hasDropdown?: boolean;
  submenu?: NavSubItem[];
}

type EfectoAcceso =
  | 'ninguno' | 'brillo' | 'latido' | 'rebote'
  | 'pulso' | 'sacudida' | 'flotar' | 'resplandor' | 'giro' | 'campana';

/** Un botón de la barra de accesos (botón adicional, Portal Académico, Aula Virtual). Se edita en el admin. */
interface AccesoConfig {
  activo: boolean;
  texto: string;
  url: string;
  icono?: string;
  descripcion?: string;
  efecto?: EfectoAcceso;
}

/** Acceso ya listo para pintar. */
interface AccesoVista extends AccesoConfig {
  clave: 'extra' | 'portal' | 'aula';
  destacado: boolean;
  interno: boolean;
}

const PORTAL_DEFAULT: AccesoConfig = {
  activo: true, texto: 'Portal Académico', url: 'https://www.academico.uets.edu.ec/',
  icono: 'apps', descripcion: 'Planificación, solicitudes, tutorías', efecto: 'ninguno',
};

interface SiteHeaderConfig {
  botonExtra?: AccesoConfig;
  portalAcademico?: AccesoConfig;
  /** Nuevo formato del botón Aula Virtual; si no existe se usan aulaVirtualLabel/aulaVirtualUrl. */
  aulaVirtual?: AccesoConfig;
  logoUrl: string;
  logoAlt: string;
  faviconUrl?: string;
  aulaVirtualUrl: string;
  aulaVirtualLabel: string;
  navItems: NavItem[];
}

const DEFAULT_HEADER_CONFIG: SiteHeaderConfig = {
  logoUrl: '',
  logoAlt: 'Logo Unidad Educativa Ecuador',
  aulaVirtualUrl: 'https://edu.esemtia.com/LoginEsemtia.aspx',
  aulaVirtualLabel: 'Aula Virtual',
  navItems: [
    { label: 'Inicio', routerLink: '/' },
    {
      label: 'Academico',
      routerLink: '',
      hasDropdown: true,
      submenu: [
        { label: 'Preparatoria', routerLink: '/programa/preparatoria' },
        { label: 'Basica Elemental', routerLink: '/programa/basica-elemental' },
        { label: 'Basica Media', routerLink: '/programa/basica-media' },
        { label: 'Basica Superior', routerLink: '/programa/basica-superior' },
        { label: 'Bachillerato', routerLink: '/programa/bachillerato' },
      ],
    },
    // { label: 'Admisiones', routerLink: '/admissions' }, // deshabilitada a pedido — la ruta '/admissions' ya no existe (ver app.routes.ts)
    { label: 'Eventos', routerLink: '/events' },
    { label: 'Noticias', routerLink: '/noticias' },
    {
      label: 'Vida Estudiantil',
      routerLink: '',
      hasDropdown: true,
      submenu: [
        { label: 'Nuestros Campus', routerLink: '/vida-estudiantil' },
        { label: 'Alumnos', routerLink: '/estudiantes/alumnos' },
        { label: 'Consejo Estudiantil', routerLink: '/consejo-estudiantil' },
      ],
    },
    {
      label: 'Servicios',
      routerLink: '',
      hasDropdown: true,
      submenu: [
        { label: 'Biblioteca UETS', routerLink: '/servicios/biblioteca' },
        { label: 'Instructivos', routerLink: '/servicios/instructivos' },
        { label: 'Repositorios', routerLink: '/servicios/repositorio' },
      ],
    },
    { label: 'Nosotros', routerLink: '/about' },
    { label: 'Contacto', routerLink: '/contact' },
  ],
};

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterModule, SuppressImageWarningDirective],
  templateUrl: './header.component.html',
  styleUrl: './header.component.css'
})
export class HeaderComponent implements OnInit, AfterViewInit, OnDestroy {
  currentRoute = '';
  openDropdowns = new Set<number>();
  isMobileMenuOpen = false;
  openMobileDropdowns = new Set<number>();
  config: SiteHeaderConfig = DEFAULT_HEADER_CONFIG;
  private readonly document = inject(DOCUMENT);

  @ViewChild('zonaFija') private zonaFija?: ElementRef<HTMLElement>;
  @ViewChild('fila') private fila?: ElementRef<HTMLElement>;
  @ViewChild('barra') private barra?: ElementRef<HTMLElement>;
  private observador?: ResizeObserver;
  private readonly websocket = inject(WebsocketService);
  private readonly destroy$ = new Subject<void>();

  get navItems(): NavItem[] {
    return this.config.navItems?.length ? this.config.navItems : DEFAULT_HEADER_CONFIG.navItems;
  }

  /** Botones de la barra de accesos, en orden, solo los activos con texto y enlace. */
  accesos: AccesoVista[] = [];

  private armarAccesos(): void {
    const c = this.config;
    const aulaLegado: AccesoConfig = {
      activo: true,
      texto: c.aulaVirtualLabel || 'Aula Virtual',
      url: c.aulaVirtualUrl || 'https://edu.esemtia.com/LoginEsemtia.aspx',
      icono: 'computer', descripcion: '', efecto: 'brillo',
    };
    const lista: [AccesoVista['clave'], AccesoConfig | undefined, boolean][] = [
      // Mismo efecto por defecto que el admin para configs guardadas antes de existir el campo.
      ['extra', c.botonExtra ? { efecto: 'latido', ...c.botonExtra } : undefined, false],
      ['portal', { ...PORTAL_DEFAULT, ...(c.portalAcademico ?? {}) }, false],
      ['aula', { ...aulaLegado, ...(c.aulaVirtual ?? {}) }, true],
    ];
    this.accesos = lista
      .filter(([, b]) => !!b?.activo && !!b.texto?.trim() && !!b.url?.trim())
      .map(([clave, b, destacado]) => ({
        ...b!, clave, destacado,
        url: b!.url.trim(),
        icono: b!.icono || 'link',
        efecto: b!.efecto || 'ninguno',
        // "/ruta" = página de este sitio; lo demás se abre en otra pestaña.
        interno: /^\/(?!\/)/.test(b!.url.trim()),
      }));
  }

  get logoUrl(): string {
    return this.normalizeLogoUrl(this.config.logoUrl);
  }

  constructor(
    private readonly router: Router,
    private readonly configPublica: ConfiguracionPublicaService,
  ) {}

  ngOnInit() {
    this.currentRoute = this.router.url;
    this.armarAccesos();
    this.cargarConfig();
    // Cuando se guarda el header en el panel, el sitio abierto se actualiza sin recargar.
    this.websocket.on('configuracion:site_header:actualizada')
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.cargarConfig());

    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: any) => {
        this.currentRoute = event.urlAfterRedirects;
        this.closeDropdown();
      });
  }

  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined' || !this.zonaFija) return;
    // La zona fija cambia de alto al cargar la franja, al cambiar de tamaño la ventana
    // o al abrir el menú del celular; se recalcula en cada caso.
    this.observador = new ResizeObserver(() => this.publicarAltoHeader());
    this.observador.observe(this.zonaFija.nativeElement);
    this.publicarAltoHeader();
  }

  ngOnDestroy(): void {
    this.observador?.disconnect();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private cargarConfig(): void {
    this.configPublica.get<SiteHeaderConfig>('site_header', DEFAULT_HEADER_CONFIG)
      .pipe(takeUntil(this.destroy$))
      .subscribe(config => {
        this.config = { ...DEFAULT_HEADER_CONFIG, ...config };
        this.armarAccesos();
        this.aplicarFavicon();
      });
  }

  /**
   * Publica en --alto-header cuánto ocupa arriba lo que queda fijo (franja + fila del logo y menú),
   * sin contar el menú desplegado del celular. Lo usan las barras sticky y los saltos a secciones.
   */
  private publicarAltoHeader(): void {
    const fila = this.fila?.nativeElement;
    if (!fila) return;
    const barra = this.barra?.nativeElement.offsetHeight ?? 0;
    const borde = 1; // border-b del <header>
    const alto = barra + fila.offsetHeight + borde;
    this.document.documentElement.style.setProperty('--alto-header', `${alto}px`);
  }

  /** Pone en la pestaña el favicon configurado en el admin (o el logo si no hay favicon). */
  private aplicarFavicon(): void {
    const href = this.normalizeLogoUrl(this.config.faviconUrl) || this.logoUrl;
    if (!href) return;
    let link = this.document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!link) {
      link = this.document.createElement('link');
      link.rel = 'icon';
      this.document.head.appendChild(link);
    }
    link.removeAttribute('type');
    link.href = href;
  }

  private normalizeLogoUrl(url?: string): string {
    const value = url?.trim();
    if (!value) return '';
    if (/^(https?:|data:|blob:|\/)/i.test(value)) return value;
    return `/${value.replace(/^\.?\//, '')}`;
  }

  isActive(route: string): boolean {
    // Si no hay ruta, no es activo
    if (!route) return false;
    
    // Si la ruta es '/', solo activo en home
    if (route === '/') {
      return this.currentRoute === '/';
    }
    
    // Para otras rutas, verificar que comience exactamente
    return this.currentRoute.startsWith(route);
  }

  openDropdownByIndex(index: number) {
    this.openDropdowns.add(index);
  }

  closeDropdownByIndex(index: number) {
    this.openDropdowns.delete(index);
  }

  closeDropdown() {
    this.openDropdowns.clear();
  }

  isDropdownOpen(index: number): boolean {
    return this.openDropdowns.has(index);
  }

  toggleMobileMenu() {
    this.isMobileMenuOpen = !this.isMobileMenuOpen;
  }

  closeMobileMenu() {
    this.isMobileMenuOpen = false;
    this.openMobileDropdowns.clear();
  }

  toggleMobileDropdown(index: number) {
    if (this.openMobileDropdowns.has(index)) {
      this.openMobileDropdowns.delete(index);
    } else {
      this.openMobileDropdowns.add(index);
    }
  }

  isMobileDropdownOpen(index: number): boolean {
    return this.openMobileDropdowns.has(index);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const headerElement = (event.target as HTMLElement).closest('app-header');
    if (!headerElement && this.openDropdowns.size > 0) {
      this.closeDropdown();
    }
  }
}

