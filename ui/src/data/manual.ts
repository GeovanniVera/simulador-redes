/**
 * Structured Technical Manual for SysAdmin OS (Vértice Sistemas).
 *
 * Inline formatting supported in text fields:
 *   **bold text**   -> <strong>
 *   `inline code`   -> <code>
 *
 * Organized as a progressive study ladder:
 * 01 · Inducción (RH) — Welcome email (standalone, no study pager)
 * 02 · Fundamentos de Redes
 * 03 · Administración en Ubuntu
 * 04 · Procedimientos (SOP)
 */

export interface ManualTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface ManualKeyPoint {
  label: string;
  detail: string;
}

export interface ManualDocSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  keyPoints?: ManualKeyPoint[];
  table?: ManualTable;
}

export interface ManualExample {
  id: string;
  title: string;
  context: string;
  snippet: string[];
  note?: string;
}

export interface ManualCase {
  id: string;
  title: string;
  symptom: string;
  cause: string;
  steps: string[];
  commands?: string[];
}

export interface ManualTopic {
  id: string;
  kind?: 'letter' | 'lesson';
  code?: string;
  title: string;
  tag: string;
  summary: string;
  /** Clear 1-sentence learning objective shown at the top of technical lessons. */
  objective?: string;
  meta?: {
    from?: string;
    to?: string;
    date?: string;
    subject?: string;
  };
  /** Used for standalone letters such as RH-01. */
  body?: string[];
  /** Structured grouped subsections for technical lessons. */
  sections?: ManualDocSection[];
  checklist?: string[];
  examples: ManualExample[];
  cases: ManualCase[];
}

export interface ManualModule {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  topics: ManualTopic[];
}

export interface FlatManualTopicRef {
  moduleId: string;
  moduleTitle: string;
  topic: ManualTopic;
}

export const MANUAL_MODULES: ManualModule[] = [
  {
    id: 'mod-onboarding',
    number: '01',
    title: 'Inducción (RH)',
    subtitle: 'Correo oficial de bienvenida a Vértice Sistemas',
    topics: [
      {
        id: 'topic-hr-letter',
        kind: 'letter',
        code: 'RH-01',
        title: 'Carta de Bienvenida',
        tag: 'Correo · Recursos Humanos',
        summary: 'Mensaje oficial de incorporación al equipo de Ingeniería de Sistemas.',
        meta: {
          from: 'Departamento de Recursos Humanos · Vértice Sistemas',
          to: 'Diego Navarro · Ingeniero de Sistemas',
          date: 'Día 01 · 08:30',
          subject: 'Bienvenido a Vértice Sistemas — Inicio de actividades',
        },
        body: [
          'Hola **Diego Navarro**, bienvenido a **Vértice Sistemas**.',
          'A partir de hoy tomarás el rol de **Ingeniero de Sistemas**. Tu responsabilidad dentro de esta organización abarca la **atención y el soporte técnico**, la **configuración y el mantenimiento de equipos de cómputo**, así como la **administración de nuestras redes y conectividad**.',
          'La presente guía constituye nuestro **Manual de Procedimientos**. En ella encontrarás los **conceptos fundamentales** necesarios para desempeñar tu labor, los **pasos de validación** y los **procesos estándar** que rigen nuestra infraestructura.',
          'Bienvenido al equipo; será un gusto trabajar contigo.',
          'Atentamente,\n**Departamento de Recursos Humanos de Vértice Sistemas**',
        ],
        examples: [],
        cases: [],
      },
    ],
  },
  {
    id: 'mod-networking',
    number: '02',
    title: 'Fundamentos de Redes',
    subtitle: 'Desde qué es una red hasta cálculo IPv4, subredes, gateway y puertos',
    topics: [
      {
        id: 'topic-what-is-network',
        kind: 'lesson',
        code: 'NET-01',
        title: '¿Qué es una Red?',
        tag: 'Fundamentos',
        summary: 'Componentes físicos y lógicos que conectan equipos y permiten intercambiar servicios.',
        objective:
          'Distinguir el rol de cada equipo en la topología (**PC**, **Servidor**, **Switch**, **Router** e **ISP**) y entender cómo viaja un paquete entre ellos.',
        sections: [
          {
            heading: 'Qué conecta una red empresarial',
            paragraphs: [
              'Una **red de computadoras** es un conjunto de equipos interconectados mediante enlaces físicos (cables Ethernet o fibra) o inalámbricos para compartir información y servicios internos.',
              'En cualquier red corporativa los equipos se dividen en **dos grandes grupos**: quienes consumen o publican servicios y quienes se encargan de transportar el tráfico.',
            ],
            keyPoints: [
              {
                label: 'Dispositivos finales',
                detail:
                  '**PCs de colaboradores** (`pc-04`, `pc-05`) y **Servidores** (`srv-01`) donde corren aplicaciones como HTTP o bases de datos.',
              },
              {
                label: 'Switch (Capa 2)',
                detail:
                  'Conecta equipos dentro de la **misma red local (LAN)**. Reenvía tramas directamente sin necesitar una IP propia.',
              },
              {
                label: 'Router (Capa 3)',
                detail:
                  'Conecta **redes distintas entre sí** y da salida hacia Internet. Actúa como **Default Gateway** de la oficina (`192.168.10.1`).',
              },
              {
                label: 'ISP (WAN)',
                detail:
                  'Proveedor externo (**TelInfra**) que enlaza la red corporativa con el exterior.',
              },
            ],
          },
          {
            heading: 'Cómo viaja un paquete',
            bullets: [
              '**Tráfico local (LAN):** sale por `eth0`, pasa por `sw-core` y llega directo al servidor en la misma subred.',
              '**Tráfico externo (otra subred o WAN):** sale por `eth0`, pasa por `sw-core` y se entrega a `router-01` para que decida el siguiente salto.',
            ],
          },
        ],
        examples: [
          {
            id: 'ex-net01-topology',
            title: 'Ruta de un paquete en Vértice Sistemas',
            context: 'Comparativa visual entre tráfico interno y tráfico hacia el exterior:',
            snippet: [
              'Tráfico LAN (misma subred 192.168.10.0/24):',
              '  pc-04 (192.168.10.20) ──► sw-core (L2) ──► srv-01 (192.168.10.50)',
              '',
              'Tráfico externo (otra subred / Internet):',
              '  pc-04 ──► sw-core ──► router-01 (192.168.10.1) ──► ISP TelInfra',
            ],
          },
        ],
        cases: [
          {
            id: 'case-net01-no-link',
            title: 'Un equipo cableado físicamente aún no tiene red',
            symptom: 'El cable aparece conectado al Switch de Acceso, pero el equipo muestra error.',
            cause: 'El enlace físico (Capa 1) no basta: sin una dirección IPv4 configurada (Capa 3) el equipo no puede comunicarse.',
            steps: [
              'Comprueba en el Mapa de Red que el cable no esté punteado (desconectado).',
              'Ejecuta `ip link` e `ip a` en la terminal SSH del equipo para confirmar si `eth0` tiene IP.',
            ],
            commands: ['ip link', 'ip a'],
          },
        ],
      },
      {
        id: 'topic-ipv4-basics',
        kind: 'lesson',
        code: 'NET-02',
        title: 'Direccionamiento IPv4',
        tag: 'Capa 3',
        summary: 'Estructura de los 4 octetos, rangos privados RFC 1918 y prevención de conflictos.',
        objective:
          'Leer correctamente una dirección **IPv4**, reconocer rangos privados empresariales y evitar **conflictos de IP** al dar de alta equipos.',
        sections: [
          {
            heading: 'Estructura de una dirección IPv4',
            paragraphs: [
              'Una dirección **IPv4** identifica de forma única a una interfaz de red. Mide **32 bits**, agrupados en **4 octetos de 8 bits** separados por puntos; cada octeto toma valores decimales entre **`0` y `255`**.',
            ],
            keyPoints: [
              {
                label: 'Rangos privados (RFC 1918)',
                detail:
                  'Las redes internas usan `10.0.0.0/8`, `172.16.0.0/12` o `192.168.0.0/16`. En Vértice Sistemas trabajamos en **`192.168.10.0/24`**.',
              },
              {
                label: 'Regla de unicidad',
                detail:
                  'Dos equipos **nunca** pueden compartir la misma IP en una red; hacerlo provoca un error `IP_CONFLICT`.',
              },
            ],
          },
          {
            heading: 'Mapa de IPs actual en la oficina',
            table: {
              headers: ['Equipo', 'Dirección IP', 'Rol en la red'],
              rows: [
                ['`router-01`', '`192.168.10.1`', 'Gateway LAN (Router principal)'],
                ['`pc-04`', '`192.168.10.20`', 'Estación de Ing. Mendoza (Jefe)'],
                ['`pc-05`', '`192.168.10.21` *(sugerida)*', 'Estación nueva de Luis Pérez'],
                ['`srv-01`', '`192.168.10.50`', 'Servidor de Tickets (`HTTP:443`)'],
              ],
            },
          },
        ],
        examples: [
          {
            id: 'ex-net02-octets',
            title: 'Desglose decimal y binario de una IPv4',
            context: 'Cada octeto representa 8 bits (256 valores posibles de 0 a 255):',
            snippet: [
              'IPv4 decimal :   192   .   168   .    10   .    21',
              'Binario      : 11000000.10101000.00001010.00010101  (32 bits)',
            ],
          },
        ],
        cases: [
          {
            id: 'case-net02-conflict',
            title: 'Conflicto de IP al asignar una dirección ya ocupada',
            symptom: 'Al probar conectividad aparece `[ERR] IP_CONFLICT`.',
            cause: 'Se asignó una dirección que ya utiliza otro equipo activo (por ejemplo `.1`, `.20` o `.50`).',
            steps: [
              'Consulta el Directorio de Activos para ver qué direcciones están en uso.',
              'Elige una IP libre dentro de `192.168.10.2` – `192.168.10.254` (ej. `192.168.10.21`).',
              'Guarda el cambio en `/etc/netplan/01-netcfg.yaml` y ejecuta `netplan apply`.',
            ],
            commands: ['ip a', 'netplan apply'],
          },
        ],
      },
      {
        id: 'topic-subnetting-calc',
        kind: 'lesson',
        code: 'NET-03',
        title: 'Subredes, Máscaras y Cálculo IP',
        tag: 'Capa 3 · Cálculo',
        summary: 'Interpretación de /24 vs 255.255.255.0, cálculo de hosts útiles y pertenencia a subred.',
        objective:
          'Calcular cuántas IPs utilizables ofrece un prefijo **CIDR**, descartar red/broadcast y verificar si dos equipos están en la **misma subred**.',
        sections: [
          {
            heading: 'Porción de red vs porción de host',
            paragraphs: [
              'Toda IPv4 necesita una **máscara de subred** (o prefijo CIDR como **`/24`**) para separar qué parte identifica a la **red** y qué parte identifica al **equipo (host)**.',
              'En `/24` (`255.255.255.0`), los primeros **24 bits** (`192.168.10`) son fijos para toda la oficina y los últimos **8 bits** cambian en cada equipo.',
            ],
            keyPoints: [
              {
                label: 'Fórmula de hosts útiles',
                detail: '`2^(32 - prefijo) - 2`. En `/24`: `2^8 - 2 = 254` direcciones asignables (`.1` a `.254`).',
              },
              {
                label: 'Direcciones reservadas',
                detail:
                  'La primera dirección (`.0`) identifica la **red completa** y la última (`.255`) es el **broadcast**. Nunca se asignan a un PC.',
              },
            ],
          },
          {
            heading: 'Tabla rápida de prefijos CIDR',
            table: {
              headers: ['CIDR', 'Máscara decimal', 'Total IPs', 'Hosts útiles'],
              rows: [
                ['`/24`', '`255.255.255.0`', '256', '**254** (`.1` – `.254`)'],
                ['`/25`', '`255.255.255.128`', '128', '**126** (`.1` – `.126`)'],
                ['`/26`', '`255.255.255.192`', '64', '**62** (`.1` – `.62`)'],
                ['`/28`', '`255.255.255.240`', '16', '**14** (`.1` – `.14`)'],
                ['`/30`', '`255.255.255.252`', '4', '**2** (enlaces punto a punto)'],
              ],
            },
          },
          {
            heading: 'Cómo saber si dos IPs están en la misma subred',
            paragraphs: [
              'Aplica la máscara sobre ambas IPs (operación **AND**). Si los octetos de red coinciden (`192.168.10.0`), hablan directo por el Switch; si difieren (`192.168.99.0`), necesitan un Router que enrute entre ambas.',
            ],
          },
        ],
        checklist: [
          'Confirma el prefijo de la oficina: `/24` (`255.255.255.0`).',
          'Mantén los 3 primeros octetos iguales: `192.168.10.x`.',
          'Descarta `.0`, `.255` y las IPs ya ocupadas (`.1`, `.20`, `.50`).',
          'Escribe la IP elegida en notación CIDR: `192.168.10.21/24`.',
        ],
        examples: [
          {
            id: 'ex-net03-same-subnet',
            title: 'Comprobación AND entre pc-05, err-pc y srv-01',
            context: 'Cómo decide el kernel si el destino es local o remoto:',
            snippet: [
              'srv-01 : 192.168.10.50  AND  255.255.255.0  =  192.168.10.0  (Red A)',
              'pc-05  : 192.168.10.21  AND  255.255.255.0  =  192.168.10.0  (Red A -> LOCAL)',
              'err-pc : 192.168.99.20  AND  255.255.255.0  =  192.168.99.0  (Red B -> REMOTA)',
            ],
          },
        ],
        cases: [
          {
            id: 'case-net03-broadcast',
            title: 'Netplan rechaza 192.168.10.0/24 o 192.168.10.255/24',
            symptom: '`netplan apply` devuelve error indicando dirección de red o broadcast.',
            cause: 'En `/24`, `.0` y `.255` están reservadas y no pueden usarse en un host.',
            steps: [
              'Abre `/etc/netplan/01-netcfg.yaml` con `nano`.',
              'Cambia la IP por un host válido dentro del rango libre (ej. `192.168.10.21/24`).',
              'Ejecuta `netplan apply`.',
            ],
            commands: ['nano /etc/netplan/01-netcfg.yaml', 'netplan apply'],
          },
          {
            id: 'case-net03-wrong-subnet',
            title: 'Equipo configurado en 192.168.99.20/24 pierde acceso a srv-01',
            symptom: '`ping 192.168.10.50` falla con `[ERR] GATEWAY_UNREACHABLE`.',
            cause: 'La subred `192.168.99.0/24` no coincide con la LAN corporativa y ningún router atiende `192.168.99.1`.',
            steps: [
              'Revisa `ip a` para detectar la subred equivocada.',
              'Corrige `addresses` a `192.168.10.20/24` (o `.21/24`) y `via: 192.168.10.1`.',
              'Aplica con `netplan apply` y confirma con `ping 192.168.10.50`.',
            ],
            commands: ['ip a', 'nano /etc/netplan/01-netcfg.yaml', 'netplan apply', 'ping 192.168.10.50'],
          },
        ],
      },
      {
        id: 'topic-gateway',
        kind: 'lesson',
        code: 'NET-04',
        title: 'Default Gateway y Enrutamiento',
        tag: 'Enrutamiento',
        summary: 'Cómo consulta Linux su tabla de rutas y cuándo utiliza la puerta de enlace.',
        objective:
          'Interpretar `ip route`, configurar correctamente el **Default Gateway** (`192.168.10.1`) y diagnosticar errores de enrutamiento.',
        sections: [
          {
            heading: 'Cómo decide el kernel por dónde enviar cada paquete',
            paragraphs: [
              'Antes de transmitir un paquete, Linux consulta su **tabla de enrutamiento** (`ip route`).',
            ],
            bullets: [
              '**Destino en tu misma subred (`192.168.10.0/24`):** se entrega directo por `eth0` a través del Switch.',
              '**Destino en otra red (`default` / `0.0.0.0/0`):** se envía al **Default Gateway** (`192.168.10.1`) para que `router-01` lo enrute.',
            ],
          },
          {
            heading: 'Códigos de error de Gateway',
            table: {
              headers: ['Código', 'Significado'],
              rows: [
                ['`NO_GATEWAY`', 'El destino está fuera de tu subred y no tienes ruta `default` configurada.'],
                ['`INVALID_GATEWAY`', 'La IP del gateway está fuera de la subred local de tu equipo.'],
                ['`GATEWAY_UNREACHABLE`', 'Ningún router activo responde en la IP configurada como gateway.'],
              ],
            },
          },
        ],
        examples: [
          {
            id: 'ex-net04-routes',
            title: 'Salida esperada de ip route en un cliente configurado',
            context: 'Ruta por defecto apuntando al router y ruta directa de la LAN:',
            snippet: [
              '# ip route',
              'default via 192.168.10.1 dev eth0 proto static',
              '192.168.10.0/24 dev eth0 proto kernel scope link src 192.168.10.21',
            ],
          },
        ],
        cases: [
          {
            id: 'case-net04-no-gw',
            title: 'Falta la ruta default en ip route',
            symptom: '`ip route` solo muestra la ruta LAN y falta `default via 192.168.10.1`.',
            cause: 'El bloque `routes:` de `/etc/netplan/01-netcfg.yaml` quedó comentado o ausente.',
            steps: [
              'Abre `/etc/netplan/01-netcfg.yaml` y activa `routes:` con `to: default` y `via: 192.168.10.1`.',
              'Ejecuta `netplan apply` y confirma la nueva línea en `ip route`.',
            ],
            commands: ['ip route', 'nano /etc/netplan/01-netcfg.yaml', 'netplan apply'],
          },
        ],
      },
      {
        id: 'topic-ports-firewall',
        kind: 'lesson',
        code: 'NET-05',
        title: 'DNS, Puertos y Servicios',
        tag: 'Capa 4 · DNS',
        summary: 'Resolución de nombres y diferencia entre conectividad IP (ping) y acceso a un puerto TCP.',
        objective:
          'Entender cómo Linux traduce nombres (`srv-01`) a IPs y por qué un servidor puede responder a `ping` pero rechazar una conexión en el puerto `443`.',
        sections: [
          {
            heading: 'Resolución de nombres (Hosts y DNS)',
            paragraphs: [
              'Para no memorizar IPs, Linux traduce nombres a direcciones consultando en orden: primero el archivo local **`/etc/hosts`** y luego el servidor DNS configurado en **`/etc/resolv.conf`** (`192.168.10.50`).',
            ],
          },
          {
            heading: 'Puertos y servicios de Capa 4',
            paragraphs: [
              'Dentro de un mismo servidor conviven varios programas; cada servicio escucha en un **puerto TCP/UDP** específico. Que el `ping` funcione solo valida **Capa 3**; para acceder a una app el servicio debe estar en **`LISTEN`** y permitido por el firewall.',
            ],
            table: {
              headers: ['Puerto', 'Protocolo', 'Servicio habitual'],
              rows: [
                ['`22`', 'TCP', 'SSH (administración remota)'],
                ['`53`', 'UDP/TCP', 'DNS (resolución de dominios)'],
                ['`443`', 'TCP', 'HTTPS / Portal interno (`srv-01`)'],
                ['`5432`', 'TCP', 'PostgreSQL (bloqueado por seguridad)'],
              ],
            },
          },
        ],
        examples: [
          {
            id: 'ex-net05-ss',
            title: 'Listar puertos escuchando en srv-01',
            context: 'Ejecuta `ss -tulnp` directamente en la sesión SSH de `srv-01`:',
            snippet: [
              '# ss -tulnp',
              'Netid  State   Local Address:Port   Process',
              'tcp    LISTEN  0.0.0.0:22           users:(("sshd"))',
              'tcp    LISTEN  0.0.0.0:443          users:(("http"))',
            ],
          },
        ],
        cases: [
          {
            id: 'case-net05-port-blocked',
            title: 'Ping OK pero falla la validación del puerto 443',
            symptom: '`ping srv-01` responde en 3ms, pero el ticket reporta `PORT_BLOCKED` o `SERVICE_DOWN`.',
            cause: 'Hay conectividad IP, pero el servicio HTTP está detenido o el firewall bloquea el puerto 443.',
            steps: [
              'Abre SSH en `srv-01` y ejecuta `ss -tulnp` para confirmar `0.0.0.0:443` en `LISTEN`.',
              'Comprueba el servicio con `systemctl status http`.',
            ],
            commands: ['ss -tulnp', 'systemctl status http'],
          },
        ],
      },
    ],
  },
  {
    id: 'mod-ubuntu',
    number: '03',
    title: 'Administración en Ubuntu',
    subtitle: 'Archivos de red en /etc, Netplan YAML y herramientas de diagnóstico CLI',
    topics: [
      {
        id: 'topic-ubuntu-etc',
        kind: 'lesson',
        code: 'UBU-01',
        title: 'Archivos clave de red en /etc',
        tag: 'Ubuntu Linux',
        summary: 'Mapa de los archivos de texto plano que gobiernan la red en un equipo Ubuntu.',
        objective:
          'Saber exactamente **qué archivo abrir en `/etc`** cuando necesitas revisar o cambiar el nombre, DNS o dirección IP de un equipo Ubuntu.',
        sections: [
          {
            heading: 'Los 5 archivos que debes conocer',
            paragraphs: [
              'En Linux la configuración del sistema vive en archivos de texto plano dentro de **`/etc`**. Conocer esta estructura te permite auditar cualquier host en segundos.',
            ],
            table: {
              headers: ['Ruta', 'Para qué sirve'],
              rows: [
                ['`/etc/netplan/01-netcfg.yaml`', 'Configuración persistente de `eth0` (IP, máscara, gateway y DNS).'],
                ['`/etc/resolv.conf`', 'Servidores DNS activos (actualizado automáticamente por `netplan apply`).'],
                ['`/etc/hosts`', 'Resolución local estática de nombres (`router-01`, `srv-01`).'],
                ['`/etc/hostname`', 'Nombre del equipo en la red.'],
                ['`/var/log/syslog`', 'Bitácora de eventos y errores de `systemd-networkd` y Netplan.'],
              ],
            },
          },
        ],
        examples: [
          {
            id: 'ex-ubu01-files',
            title: 'Auditoría rápida de /etc al entrar a un equipo',
            context: 'Comandos de solo lectura para inspeccionar un host:',
            snippet: [
              '# cat /etc/hostname',
              '# cat /etc/hosts',
              '# cat /etc/resolv.conf',
              '# ls -la /etc/netplan',
              '# cat /var/log/syslog',
            ],
          },
        ],
        cases: [
          {
            id: 'case-ubu01-dns-empty',
            title: '/etc/resolv.conf no muestra ningún nameserver',
            symptom: '`cat /etc/resolv.conf` indica que no hay servidores DNS configurados.',
            cause: 'El bloque `nameservers:` no está activo en Netplan o falta aplicar cambios.',
            steps: [
              'Activa `nameservers` apuntando a `192.168.10.50` en `/etc/netplan/01-netcfg.yaml`.',
              'Ejecuta `netplan apply` y revisa de nuevo `cat /etc/resolv.conf`.',
            ],
            commands: ['cat /etc/resolv.conf', 'netplan apply'],
          },
        ],
      },
      {
        id: 'topic-ubuntu-netplan',
        kind: 'lesson',
        code: 'UBU-02',
        title: 'Configuración de Red con Netplan',
        tag: 'Ubuntu · Netplan',
        summary: 'Cómo editar /etc/netplan/01-netcfg.yaml en nano y aplicar cambios sin errores YAML.',
        objective:
          'Escribir y aplicar un archivo **Netplan v2** válido para asignar IP estática, gateway y DNS a un cliente Ubuntu como **`pc-05`**.',
        sections: [
          {
            heading: 'Reglas de oro de YAML en Netplan',
            paragraphs: [
              'Ubuntu moderno usa **Netplan** para configurar la red de forma declarativa. Guardar el archivo en `nano` **no aplica los cambios automáticamente**: siempre debes ejecutar **`netplan apply`** después.',
            ],
            keyPoints: [
              {
                label: 'Indentación estricta con espacios',
                detail: 'Usa siempre **2 espacios por nivel** y **nunca tabulaciones**. En `nano`, la tecla `Tab` ya inserta 2 espacios y `Enter` auto-indenta.',
              },
              {
                label: 'Atajo rápido para descomentar',
                detail: 'En `nano` puedes seleccionar líneas comentadas y pulsar **`Ctrl+/`** (o borrar solo el `#`) sin perder la alineación.',
              },
              {
                label: 'Notación CIDR obligatoria',
                detail: 'Las direcciones en `addresses:` siempre llevan prefijo (ej. `192.168.10.21/24`, nunca sin `/24`).',
              },
            ],
          },
        ],
        checklist: [
          'Abre el archivo: `nano /etc/netplan/01-netcfg.yaml`.',
          'Mantén `version: 2`, `eth0:` y `dhcp4: false`.',
          'Activa `addresses:` con una IP libre en CIDR (`192.168.10.21/24`).',
          'Activa `routes:` con `to: default` y `via: 192.168.10.1`.',
          'Activa `nameservers:` → `addresses:` con `192.168.10.50`.',
          'Guarda (`Ctrl+O`), sal (`Ctrl+X`) y aplica con `netplan apply`.',
        ],
        examples: [
          {
            id: 'ex-ubu02-yaml',
            title: 'Archivo /etc/netplan/01-netcfg.yaml completo para pc-05',
            context: 'Estructura final válida tras descomentar y ajustar el archivo:',
            snippet: [
              'network:',
              '  version: 2',
              '  renderer: networkd',
              '  ethernets:',
              '    eth0:',
              '      dhcp4: false',
              '      addresses:',
              '        - 192.168.10.21/24',
              '      routes:',
              '        - to: default',
              '          via: 192.168.10.1',
              '      nameservers:',
              '        addresses:',
              '          - 192.168.10.50',
            ],
          },
        ],
        cases: [
          {
            id: 'case-ubu02-yaml-error',
            title: 'Error de sintaxis YAML al ejecutar netplan apply',
            symptom: '`netplan apply` rechaza el archivo indicando una línea exacta.',
            cause: 'Falta `/24` en la IP, falta `version: 2` o se desalineó un nivel de indentación.',
            steps: [
              'Ubica el número de línea reportado usando la columna izquierda de números en `nano`.',
              'Verifica que cada bloque hijo tenga exactamente 2 espacios más que su padre.',
              'Guarda (`Ctrl+O`), sal (`Ctrl+X`) y corre `netplan apply`.',
            ],
            commands: ['nano /etc/netplan/01-netcfg.yaml', 'netplan apply'],
          },
        ],
      },
      {
        id: 'topic-ubuntu-cli',
        kind: 'lesson',
        code: 'UBU-03',
        title: 'Diagnóstico desde la CLI',
        tag: 'Ubuntu · CLI',
        summary: 'Referencia agrupada de comandos disponibles en las sesiones SSH como root.',
        objective:
          'Dominar los comandos esenciales de **exploración**, **configuración** y **diagnóstico de red** en Ubuntu.',
        sections: [
          {
            heading: 'Flujo de diagnóstico recomendado',
            paragraphs: [
              'Como inicias sesión directamente como **`root`** (prompt `#`), no necesitas escribir `sudo`. Sigue siempre el orden de capas: **Interfaz (`ip a`) → Rutas (`ip route`) → Conectividad (`ping`) → Servicios (`ss -tulnp`)**.',
            ],
            table: {
              headers: ['Comando', 'Función'],
              rows: [
                ['`ls [-la] [ruta]` / `cd` / `pwd`', 'Navegar y listar archivos en el sistema.'],
                ['`cat <archivo>` / `nano <archivo>`', 'Leer o editar archivos en `/etc` (con `Ctrl+O` y `Ctrl+X`).'],
                ['`ip a` / `ip route` / `ip link`', 'Consultar IPs asignadas, gateway y estado de `eth0`.'],
                ['`netplan apply` / `netplan get`', 'Validar/aplicar o consultar `/etc/netplan/01-netcfg.yaml`.'],
                ['`ping <ip|host>`', 'Probar conectividad real (resuelve `/etc/hosts`, ej. `ping srv-01`).'],
                ['`ss -tulnp` / `systemctl status`', 'Ver puertos escuchando y estado de `systemd-networkd` o `http`.'],
              ],
            },
          },
        ],
        examples: [
          {
            id: 'ex-ubu03-commands',
            title: 'Secuencia rápida de verificación de un equipo',
            context: 'Comprueba todo el estado de red en 4 comandos:',
            snippet: [
              '# ip a',
              '# ip route',
              '# ping srv-01',
              '# ss -tulnp',
            ],
          },
        ],
        cases: [
          {
            id: 'case-ubu03-ping-host',
            title: 'Confirmar conectividad y resolución local en un paso',
            symptom: 'Quieres verificar que un equipo recién integrado alcanza el servidor de tickets.',
            cause: '`ping srv-01` valida simultáneamente `/etc/hosts`, el direccionamiento IPv4 y la ruta por el Switch.',
            steps: [
              'Ejecuta `ping srv-01` desde la terminal SSH del equipo.',
              'Confirma que resuelve a `192.168.10.50` con `status=OK` (3ms).',
            ],
            commands: ['ping srv-01', 'ip route'],
          },
        ],
      },
    ],
  },
  {
    id: 'mod-procedures',
    number: '04',
    title: 'Procedimientos (SOP)',
    subtitle: 'Guías operativas estándar para alta de equipos y cierre de tickets',
    topics: [
      {
        id: 'topic-proc-001',
        kind: 'lesson',
        code: 'PROC-001',
        title: 'Alta e integración de estación cliente Ubuntu',
        tag: 'SOP Oficial',
        summary: 'Procedimiento paso a paso para unir una estación nueva (pc-05) a la LAN corporativa.',
        objective:
          'Integrar una estación Ubuntu nueva a la red **`192.168.10.0/24`** combinando cálculo de subred (`NET-03`) y Netplan (`UBU-02`).',
        sections: [
          {
            heading: 'Cuándo aplicar este procedimiento',
            paragraphs: [
              'Aplica `PROC-001` siempre que se incorpore un nuevo equipo físico a la red (como **`pc-05`** de Luis Pérez) o cuando una estación pierda conectividad por una configuración IP inválida.',
            ],
            table: {
              headers: ['Parámetro corporativo', 'Valor estándar en Vértice Sistemas'],
              rows: [
                ['Subred LAN', '`192.168.10.0/24` (`255.255.255.0`)'],
                ['Default Gateway', '`192.168.10.1` (`router-01`)'],
                ['DNS corporativo', '`192.168.10.50` (`srv-01`)'],
                ['Archivo Netplan', '`/etc/netplan/01-netcfg.yaml`'],
              ],
            },
          },
        ],
        checklist: [
          'Abre SSH en el equipo afectado desde el Mapa de Red o el Directorio (`[>]`).',
          'Revisa el estado inicial con `ip a` e `ip route`.',
          'Edita `nano /etc/netplan/01-netcfg.yaml`: descomenta `addresses` (`192.168.10.21/24`), `routes` (`via: 192.168.10.1`) y `nameservers` (`192.168.10.50`).',
          'Guarda (`Ctrl+O`), sal (`Ctrl+X`) y aplica con `netplan apply`.',
          'Valida con `ping srv-01` y confirma que el enlace cambie a verde en el Mapa de Red.',
        ],
        examples: [
          {
            id: 'ex-proc001-walkthrough',
            title: 'Secuencia completa para dar de alta pc-05 (#TK-102)',
            context: 'Comandos en orden desde la sesión SSH de `pc-05`:',
            snippet: [
              '# ip a',
              '# cd /etc/netplan',
              '# nano 01-netcfg.yaml          # Quita "#" (o usa Ctrl+/) en addresses, routes y nameservers',
              '# netplan apply',
              '# ip route',
              '# ping srv-01',
              'Reply from 192.168.10.50: time=3ms status=OK',
            ],
          },
        ],
        cases: [
          {
            id: 'case-proc001-pc05',
            title: 'Integrar estación nueva pc-05 de Luis Pérez',
            symptom: '`PC-05` muestra `[!] SIN NETPLAN` en el Mapa de Red y `Error` en el Directorio.',
            cause: 'El archivo `/etc/netplan/01-netcfg.yaml` de fábrica trae la configuración estática comentada.',
            steps: [
              'Abre SSH en `pc-05` y ejecuta `nano /etc/netplan/01-netcfg.yaml`.',
              'Descomenta los bloques de `addresses`, `routes` y `nameservers` (usa `Ctrl+/` o borra `#`).',
              'Guarda (`Ctrl+O`), sal (`Ctrl+X`), aplica con `netplan apply` y valida `#TK-102`.',
            ],
            commands: ['nano /etc/netplan/01-netcfg.yaml', 'netplan apply', 'ping srv-01'],
          },
        ],
      },
      {
        id: 'topic-proc-002',
        kind: 'lesson',
        code: 'PROC-002',
        title: 'Validación y cierre de Tickets de Soporte',
        tag: 'SOP Oficial',
        summary: 'Cómo verificar criterios técnicos en vivo contra el motor de red y cerrar folios.',
        objective:
          'Confirmar que todos los requerimientos de un ticket cumplen en el motor real antes de darlo por cerrado.',
        sections: [
          {
            heading: 'Cómo funciona el validador automático',
            paragraphs: [
              'Cada folio en **`https://tickets.empresa.local`** ejecuta una prueba real de extremo a extremo (origen → ruta física → IP/Gateway → puerto/servicio destino).',
              'Si la validación falla, el ticket permanece abierto mostrando el **código de error exacto** y los accesos directos a las lecturas recomendadas para resolverlo.',
            ],
          },
        ],
        checklist: [
          'Abre el Navegador → marcador **Tickets**.',
          'Selecciona el folio abierto (`#TK-101` o `#TK-102`) y revisa sus requerimientos.',
          'Pulsa **Validar y Cerrar Ticket**.',
          'Confirma el recuadro verde ✅ y el cambio de estado a **Resuelto**.',
        ],
        examples: [
          {
            id: 'ex-proc002-results',
            title: 'Resultados posibles al validar un ticket',
            context: 'Comparativa entre validación aprobada y rechazada:',
            snippet: [
              '✅ Validación exitosa: pc-05 alcanzó srv-01 (192.168.10.50:443) en 3ms.',
              '   Ruta: pc-05 → sw-core → srv-01',
              '',
              '❌ Fallo [INVALID_IP]: pc-05 no tiene dirección IP configurada.',
            ],
          },
        ],
        cases: [
          {
            id: 'case-proc002-recheck',
            title: 'Re-validar un ticket tras corregir Netplan',
            symptom: 'El primer intento marcó `❌ Fallo [INVALID_IP]` o `[GATEWAY_UNREACHABLE]`.',
            cause: 'El equipo todavía no tenía aplicada una configuración de red válida.',
            steps: [
              'Aplica los cambios en `/etc/netplan/01-netcfg.yaml` y ejecuta `netplan apply`.',
              'Vuelve al ticket en el navegador y pulsa nuevamente **Validar y Cerrar Ticket**.',
            ],
          },
        ],
      },
    ],
  },
];

/** Flat ordered list of technical lessons (excludes standalone RH welcome email). */
export function getFlatManualLessons(): FlatManualTopicRef[] {
  const flat: FlatManualTopicRef[] = [];
  for (const mod of MANUAL_MODULES) {
    for (const topic of mod.topics) {
      if (topic.kind === 'letter') continue;
      flat.push({
        moduleId: mod.id,
        moduleTitle: mod.title,
        topic,
      });
    }
  }
  return flat;
}
