# Mis Ingresos

App personal para registrar ingresos extra y analizarlos por semana, mes y año.
Sincroniza entre celu y compu con Firebase. Privada: solo tu cuenta accede a los datos.

## Puesta en marcha (una sola vez)

### 1. Crear el proyecto en Firebase
- Entrá a https://console.firebase.google.com → **Agregar proyecto**.
- Adentro, registrá una app **Web** (ícono `</>`). Te va a dar un objeto `firebaseConfig`.

### 2. Pegar las credenciales
- Abrí `firebase-config.js` y reemplazá los valores `TU_...` por los de tu proyecto.

### 3. Activar el login
- En la consola: **Authentication → Comenzar → Email/Password → Habilitar**.
- En la pestaña **Users → Agregar usuario**: creá TU cuenta (email + contraseña).
  Esa es la única cuenta que vas a usar para entrar.

### 4. Crear la base de datos
- **Firestore Database → Crear base de datos** (modo producción, región `southamerica-east1`).

### 5. Desplegar
```bash
npm install -g firebase-tools     # si no lo tenés
firebase login
firebase use --add                # elegí tu proyecto
firebase deploy
```
Esto publica el sitio Y las reglas de seguridad (`firestore.rules`).

Listo: abrí la URL que te da Firebase Hosting, entrá con tu cuenta y desde el celu
tocá **"Agregar a pantalla de inicio"** para instalarla como app.

## Seguridad
Las reglas (`firestore.rules`) bloquean todo salvo `usuarios/{tuUID}/ingresos`.
Aunque alguien tenga la URL, sin tu login no ve ni un dato.

## Modelo de datos
`usuarios/{uid}/ingresos/{id}` → `{ monto, fecha, categoria, nota, createdAt }`
