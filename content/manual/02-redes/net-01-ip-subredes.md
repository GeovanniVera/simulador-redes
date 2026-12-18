---
id: net-01
moduleId: mod-redes
moduleNumber: "02"
moduleTitle: "Fundamentos de Redes"
moduleSubtitle: "Direccionamiento IPv4, subredes, gateway y DNS"
kind: lesson
code: "NET-01"
title: "IPv4, Máscaras de Subred y Gateway"
tag: "Capa 3"
summary: "Cómo determinar si dos hosts están en la misma subred y cuándo interviene el router (gateway)."
objective: "Configurar direcciones IPv4 válidas con su máscara CIDR y puerta de enlace sin generar conflictos."
---

## Dirección IPv4 y Prefijo CIDR

Una dirección IPv4 identifica a una interfaz de red dentro de una subred. El prefijo CIDR (por ejemplo `/24`, equivalente a `255.255.255.0`) separa la **porción de red** de la **porción de host**.

- En una red `/24` (`192.168.10.0/24`), la primera dirección (`192.168.10.0`) es la red y la última (`192.168.10.255`) es el broadcast.
- Las direcciones utilizables para hosts van desde `.1` hasta `.254`.

## Puerta de Enlace (Gateway) y DNS

- **Gateway por defecto**: Es la IP del router en tu misma subred (`192.168.10.1`) hacia donde se envían paquetes destinados a otras redes.
- **DNS**: Traduce nombres como `tickets.vertice.local` a su dirección IP (`192.168.10.50`) consultando el puerto `UDP/53`.
