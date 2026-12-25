# Conectar un asistente MCP a LibreCarga

En el menú de Configuración, abre **Asistentes de IA y MCP** y comprueba la empresa y el RFC. Este acceso se administra por persona y empresa. Para administrarlo necesitas un rol financiero habilitado y una empresa con el piloto de conciliación activo.

1. Escribe un nombre para identificar al asistente y elige si puede preparar propuestas. La configuración inicial permite consultar.
2. Genera la clave. Las claves nuevas duran siete días, equivalentes a 168 horas desde su emisión.
3. Copia la dirección del servidor y la clave. Configura el transporte HTTP y la autenticación Bearer con el almacenamiento privado de tu cliente MCP. En Codex, usa una variable de entorno privada o el almacenamiento local cifrado.
4. Abre una nueva sesión del cliente y carga las herramientas MCP. La lista de conexiones muestra el último uso tras una conexión válida.

El portapapeles permite copiar la clave durante un minuto sin mostrarla. Guarda la clave en ese momento y evita pegarla en chats, mensajes o capturas.

## Renovar o revocar

**Renovar acceso** emite una clave de siete días con los permisos de la anterior. La clave anterior sigue activa durante la sustitución. El máximo de cinco accesos incluye ambas claves temporalmente.

Actualiza el cliente, confirma que aparezca el último uso en la nueva conexión y selecciona **Completar renovación**. Al revocar una clave se bloquea el acceso y quedan sin efecto las propuestas pendientes asociadas. Los acuses y registros aprobados se conservan.

La lista de conexiones muestra un aviso cuando falta menos de un día. El historial muestra las conexiones expiradas o revocadas.

## Revisar propuestas

En **Tesorería → Conciliación bancaria → Propuestas de IA**, consulta tus propuestas recientes de la empresa o selecciona una cuenta para filtrar. Los enlaces directos abren la solicitud con la cuenta correspondiente. Revisa importes, referencias, archivos y saldos antes de decidir desde LibreCarga. Las propuestas vencen a los treinta minutos o al vencer la clave correspondiente, lo que ocurra primero.

En una conexión OAuth, la autorización nueva admite hasta siete días. Para renovarla, solicita una nueva autorización para la empresa después del vencimiento o de la revocación y vuelve a iniciar sesión en tu cliente OAuth. Puedes consultar la actividad y revocar el acceso desde la misma pantalla.
