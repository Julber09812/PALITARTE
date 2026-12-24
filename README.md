# Palitarte

Convierte una imagen en un mosaico para armar con palitos de madera (de chupete, de helado o de paleta).

**Pruébalo:** https://palitarte.vercel.app (beta gratuita, sin registro)

![Palitarte](assets/og-image.png)

## Qué problema resuelve

Hacer un mosaico con palitos es una manualidad clásica del colegio. Lo difícil es pasar el dibujo a los palitos sin que se deforme y saber cuántos comprar. Palitarte hace ese cálculo y entrega un plano listo para imprimir.

## Qué hace

- Reduce la imagen a una cuadrícula y elige los colores.
- Calcula el tamaño final, los palitos necesarios y las piezas por pegar.
- Muestra un plano numerado y una vista 3D que se puede girar.
- Puede usar solo las témperas que tienes, o tonos de madera.
- Da relieve con capas extra de palitos.
- Permite recortar la imagen y corregir el mosaico a mano.
- Descarga una guía paso a paso en PDF, una plantilla a tamaño real (A4, Carta o A3) y el plano en PNG.

La imagen se procesa en el navegador: no se sube a ningún servidor.

## Cómo se usa

1. Sube una imagen, arrástrala a la página o elige un ejemplo.
2. Ajusta el tipo de palito, el nivel de detalle, los colores y el relieve.
3. Descarga la guía o la plantilla, imprímela y arma el mosaico.

Funciona mejor con dibujos, logos y emojis de pocos colores.

## Con qué está hecho

- HTML, CSS y JavaScript, sin framework ni paso de compilación.
- Canvas 2D para procesar la imagen y dibujar el plano.
- [three.js](https://threejs.org) para la vista 3D.
- [jsPDF](https://github.com/parallax/jsPDF) para los PDF.
- Vercel para publicar la web y contar visitas.

| Archivo | Qué contiene |
|---|---|
| `index.html`, `styles.css` | La página y su diseño |
| `app.js` | Colores, cuadrícula, piezas, conteo y plano |
| `recorte.js` | Recorte de la imagen |
| `descargas.js` | PDF, plantilla y botón de compartir |
| `vista3d.js` | Vista 3D |
| `lib/vendor/` | three.js y jsPDF |

## Cómo correrlo

No hay que instalar dependencias ni configurar claves. Con Python instalado, desde la carpeta del proyecto:

```
python -m http.server 5317
```

Luego abre http://localhost:5317. Hace falta un servidor local porque la vista 3D no carga si abres `index.html` directamente.

## Cómo lo hice con Claude Code

Desarrollé Palitarte con Claude Code, por etapas:

1. **Definir el alcance.** Escribí la idea, el público y las decisiones en un documento del proyecto, y dejé para después lo que no era esencial.
2. **Prototipo.** Primero, solo lo básico: subir una imagen, ver la cuadrícula y contar los palitos.
3. **Ampliar.** Luego llegaron la vista 3D, los PDF, la caja de témperas, el recorte y la corrección a mano.
4. **Publicar.** La beta salió en Vercel en noviembre de 2026.

## Estado

Beta. Las hojas A2 y A1 y el «Mural de clase» aparecen en la web como «Próximamente»: todavía no funcionan.
