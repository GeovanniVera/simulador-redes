---
id: sop-01
moduleId: mod-sop
moduleNumber: "04"
moduleTitle: "Procedimientos (SOP)"
moduleSubtitle: "Metodología de diagnóstico de fallas paso a paso"
kind: lesson
code: "SOP-01"
title: "Diagnóstico de Conectividad de Capa 1 a Capa 7"
tag: "SOP"
summary: "Orden lógico para aislar si una falla es física, de IP/subred, de DNS, de firewall o de saturación de hardware."
objective: "Resolver tickets de conectividad siguiendo una secuencia sistemática de verificación."
---

## Secuencia recomendada

- **1. Capa Física / NIC**: Verifica con `ip link` o `ethtool eth0` que la interfaz esté `UP` y con enlace detectado.
- **2. Capa IP / Rutas**: Comprueba con `ip a` e `ip r` que exista IP válida, máscara correcta y ruta `default via <gateway>`.
- **3. Conectividad ICMP**: Haz `ping <ip_gateway>` y luego `ping <ip_destino>`.
- **4. DNS y Servicios**: Prueba `dig <dominio>`, `ss -tulnp` y `systemctl status <servicio>` (revisa `free -h` si un servicio no arranca por falta de RAM).
