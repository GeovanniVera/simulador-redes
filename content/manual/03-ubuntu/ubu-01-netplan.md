---
id: ubu-01
moduleId: mod-ubuntu
moduleNumber: "03"
moduleTitle: "Administración en Ubuntu"
moduleSubtitle: "Netplan, iproute2 y diagnóstico de hardware"
kind: lesson
code: "UBU-01"
title: "Configuración de Red con Netplan v2"
tag: "Ubuntu"
summary: "Edición de /etc/netplan/01-netcfg.yaml, validación de sintaxis YAML y aplicación con netplan apply."
objective: "Aplicar configuraciones estáticas en Ubuntu Server/Desktop usando Netplan sin errores de indentación."
---

## Flujo de trabajo en Netplan

- Inspecciona el estado actual con `ip a` y `ip route`.
- Edita el archivo `/etc/netplan/01-netcfg.yaml` usando `nano /etc/netplan/01-netcfg.yaml` (usa **espacios**, nunca tabulaciones `TAB`).
- Valida y aplica los cambios con `sudo netplan apply`.

## Inspección de Hardware y Recursos

- `free -h`: Muestra la memoria RAM total, usada por el sistema/servicios y disponible.
- `lscpu`: Muestra núcleos de CPU, frecuencia y slots de tarjetas de red (NIC).
- `ethtool eth0`: Muestra la velocidad negociada (`100Mb/s` vs `1000Mb/s`) y si hay enlace físico detectado.
