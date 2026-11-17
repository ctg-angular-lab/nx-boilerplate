1- Usuario ingresa a registro de usuario
2- Registro de usuario tiene un boton ingresar con cuenta de gmail(usando Google OAuth) usando los patrones Federated Identity Token Exchange & Pre-fill Profile Flow.
3- El usuario al presionar ingresar con cuenta de Gmail acepta y accede a todos los permisos requeridos por la app(Google Account Access) y entra al formulario de registro de usuario
3.1- Los datos que se envian desde la api de google en el momento que el usuario accede a dar los permisos completan automaticamente los campos como correo, nombres, apellidos, celular(si trae la informacion correspondiente).
3.2- el formulario de datos de registro deben reponder a los datos requeridos a la interface de profesionales Activos
3.2.1- Adicional el formulario requerira los siguientes campos:
_ nombre_consultorio: (text) si el usuario no agrega un nombre por defecto tendra un nombre con contador, ej: consultorio-001,consultorio-002, etc.
_ correo_afiliados (array) si no ingresa ningun correo se asume que trabajara sin dependientes \* rol (select - requerido) solo si entra al registro de sesion como invitado, si ingresa sin invitacion no muestra este campo y por defecto tendra como valor Super_Admin
3.3- Quiero separar la responsabilidad de roles y permisos de la informacion del profesional, de modo que se guarde el guarde el usuario en una nueva coleccion que se llamara auth-users, tentativamente con los siguientes datos:

...
"email": "marianabotero1991@gmail.com",
"nombre_completo": "Mariana Botero Giraldo",
"consultorioId": "consultorio-01",
"nombre_consultorio": "Nombre que ingrese el Super_Admin",
"rol": "Super_Admin",  
 "customPermissions": [],
"isCalendarLinked": true,
"encryptedRefreshToken": "U2FsdGVkX1+v3...",
"status": "ACTIVE"
...

3.4- usar el parametro consultorioId para enlazar las siguientes bases de datos a cada consultorio: - appointments - patients - profesionalesActivos - procedimientosMedicos - historialMedico
Las siguientes bases de datos seran transversales a todas las sesiones de usuario: - auth-users(una vez este creada esta base de datos) - categoriaMedica - codigosArea
De esta forma garantizamos que los permisos solo apliquen dentro del entorno de trabajo de cada consultorio.

5- El usuario ingresa todos los datos le da click en ingresar.
6- El backend debe responder inmediatamente con el JWT de sesión (accessToken) y redirigirlo directamente al Dashboard.
6.1- A los correos que el usuario registro como afiliados les llega invitacion a unirse a la sesion del consultorio.

Consideraciondes analizadas del Flujo de Comunicación End-to-End:
Consentimiento Google: El usuario presiona "Ingresar con cuenta de Gmail". Se le solicita consentimiento explícito de identidad y de [suspicious link removed].
Prellenado del Formulario: Google retorna el code. El Gateway obtiene los datos de perfil (name, email, picture) y el refresh_token. El MFE recibe estos datos para llenar el formulario en pantalla de forma automática.
Confirmación y Afiliados:
El usuario revisa sus nombres, agrega su celular y escribe los correos de sus afiliados.
Presiona "Crear Cuenta / Ingresar".
Persistencia y Despacho:
El backend crea el User (asociando el refresh_token cifrado) y el Workspace asignándole el rol SuperAdmin.
El backend genera el JWT de sesión y responde HTTP 200 con { accessToken, user, workspace }.
El backend despacha un evento asíncrono a RabbitMQ (notification_queue) con la lista de correos afiliados.
Entrada Directa: El frontend almacena el JWT y navega al Dashboard. Los afiliados reciben su correo de invitación en segundo plano.
