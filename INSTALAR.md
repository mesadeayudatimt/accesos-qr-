# Instalar el control de accesos QR

Todo se hace con la cuenta de Google de la Mesa de Ayuda. La plataforma de averías no se toca.

## 1. Crear la base de datos
1. Entra a Google Drive con la cuenta de la Mesa de Ayuda y crea una hoja de cálculo nueva. Ponle «Control de Accesos QR».
2. No la compartas. Guarda fotos y horarios de personas.
3. En la hoja, abre **Extensiones > Apps Script**.
4. Borra lo que aparece y pega todo el contenido de `servidor/Codigo.js`.
5. En **Configuración del proyecto**, activa «Mostrar el archivo de manifiesto appsscript.json». Regresa al editor, ábrelo y pega el contenido de `servidor/appsscript.json`.
6. Guarda. Elige la función `instalar` y presiona **Ejecutar**. Acepta el permiso para usar hojas de cálculo.
7. En el registro de ejecución aparece el usuario `admin` y su PIN. Anótalo: se cambia al entrar.

## 2. Publicar la conexión
1. **Implementar > Nueva implementación > Aplicación web**.
2. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier persona**. Sin usuario y PIN no se puede ver ni registrar nada.
3. Copia la dirección que termina en `/exec` y pégala en `pagina/config.js`, entre las comillas.

## 3. Publicar la página
Sube el contenido de la carpeta `pagina` a un sitio con HTTPS, por ejemplo un repositorio nuevo de GitHub Pages de la cuenta de la Mesa de Ayuda. El código queda visible, pero no lleva nombres, fotos ni claves. No subas ahí los listados de personal.

## 4. Primera vez
1. Abre la página en el celular y da permiso de cámara y ubicación.
2. Entra como `admin`, cambia el PIN y crea los usuarios en **Ajustes**.
3. Ve a la caseta de cada estación y guarda su ubicación en **Ajustes**. Mientras tanto, la estación se elige a mano.
4. En **Personal**, sube `ejemplo-listado.xlsx` para probar. Después sube el listado real en modo «Listado completo»: las personas de ejemplo quedan dadas de baja.

## Cambios futuros
Para actualizar el código: **Implementar > Administrar implementaciones > Editar > Nueva versión**. Así la dirección no cambia.
Si se pierde el PIN del líder y no hay otro líder, borra su renglón en la pestaña Usuarios. Si era el único usuario, ejecuta `instalar` otra vez para obtener un PIN nuevo.
