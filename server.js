import express from 'express';
import multer from 'multer';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { simplify, weld, textureCompress, prune, dedup, instance } from '@gltf-transform/functions';
import draco3d from 'draco3d';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());

// Parse JSON bodies if needed, but we'll use form-data mostly
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Setup multer for memory storage or disk storage
// Disk is safer for massive files (to not run out of RAM)
const uploadDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'output');
await fs.mkdir(uploadDir, { recursive: true });
await fs.mkdir(outputDir, { recursive: true });

const upload = multer({ dest: 'uploads/' });

async function initIo() {
    const io = new NodeIO()
        .registerExtensions(KHRONOS_EXTENSIONS)
        .registerDependencies({
            'draco3d.decoder': await draco3d.createDecoderModule(),
            'draco3d.encoder': await draco3d.createEncoderModule(),
        });
    return io;
}

let ioPromise = initIo();
// Wait for meshopt to be ready
await MeshoptSimplifier.ready;

app.post('/api/compress', upload.single('model'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).send('No model uploaded.');
        }

        const inputPath = req.file.path;
        const outputPath = path.join(outputDir, `${req.file.filename}-compressed.glb`);
        
        // Settings mapped from the form
        // Draco slider 0 to 100 -> Drago encode speed / method. 100 is max compression
        const compressionLevelPercent = parseInt(req.body.compressionLevel) || 50; 
        const dracoEncodeSpeed = 10 - Math.round(compressionLevelPercent / 10); // 0 (best) to 10 (fastest). Level 100 -> speed 0

        const textureMode = req.body.textureScale; // "original", "1024", "512"
        const textureQuality = parseInt(req.body.textureQuality) || 75;
        const simplifyLevel = parseFloat(req.body.simplifyLevel) || 100;
        const doStrip = req.body.stripExtras === 'true';
        const isAggressive = req.body.aggressiveQuant === 'true';

        console.log("Full Request Body:", req.body);
        console.log(`Processing file: ${req.file.originalname}`);
        console.log(`Settings: Draco Speed ${dracoEncodeSpeed}, Texture ${textureMode} (${textureQuality}%), Simplify ${simplifyLevel}%, Strip ${doStrip}, Aggressive ${isAggressive}`);

        const io = await ioPromise;
        const document = await io.read(inputPath);

        const transforms = [];

        // 1. Initial Cleanup: Dedup and Prune
        transforms.push(dedup(), prune());

        // 2. Simplify Mesh
        if (simplifyLevel < 100) {
            const ratio = Math.max(0.0001, simplifyLevel / 100);
            console.log(`Applying Weld & Simplify with ratio ${ratio}...`);
            transforms.push(weld({ tolerance: 0.0001 }));
            // Using a much higher error allowance for aggressive targets
            const errorSetting = (simplifyLevel < 1) ? 0.1 : (simplifyLevel < 10 ? 0.05 : 0.01);
            transforms.push(simplify({ 
                simplifier: MeshoptSimplifier, 
                ratio: ratio,
                error: errorSetting
            }));
        }

        // 3. Strip Non-Essential Attributes
        if (doStrip) {
            console.log("Stripping extra attributes...");
            document.getRoot().listMeshes().forEach(mesh => {
                mesh.listPrimitives().forEach(prim => {
                    prim.setAttribute('TANGENT', null);
                    prim.setAttribute('COLOR_0', null);
                    // Keep TEXCOORD_0, but maybe strip others
                    for (let i = 1; i < 8; i++) {
                        prim.setAttribute(`TEXCOORD_${i}`, null);
                    }
                });
            });
        }

        // 4. Instancing (Great for ships with repeating parts)
        transforms.push(instance());

        // 5. Texture Compression/Scaling
        if (textureMode && textureMode !== 'original') {
            const size = parseInt(textureMode);
            console.log(`Resizing textures to ${size}x${size} @ ${textureQuality}%`);
            transforms.push(textureCompress({ 
                encoder: sharp, 
                targetFormat: 'webp', 
                resize: [size, size],
                quality: textureQuality
            }));
        }

        // 6. Final Prune before Draco
        transforms.push(prune());

        // Add Draco compression as the final step
        // Creating the extension to set quantization params
        // Draco quantization bits
        const posBits = isAggressive ? 10 : 14;
        const normBits = isAggressive ? 6 : 10;
        const uvBits = isAggressive ? 8 : 12;

        document.createExtension(KHRDracoMeshCompression)
            .setRequired(true)
            .setEncoderOptions({
                method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
                encodeSpeed: dracoEncodeSpeed,
                decodeSpeed: dracoEncodeSpeed,
                quantizationVolume: 'mesh',
                quantizationBits: {
                    'POSITION': posBits,
                    'NORMAL': normBits,
                    'COLOR': 8,
                    'TEX_COORD': uvBits,
                    'GENERIC': 10
                }
            });

        // Run the transform pipeline
        if (transforms.length > 0) {
            const getTriangles = (doc) => {
                let count = 0;
                doc.getRoot().listMeshes().forEach(m => {
                    m.listPrimitives().forEach(p => {
                        const indices = p.getIndices();
                        if (indices) count += indices.getCount() / 3;
                        else count += p.getAttribute('POSITION').getCount() / 3;
                    });
                });
                return Math.round(count);
            };

            console.log(`Triangles before: ${getTriangles(document)}`);
            await document.transform(...transforms);
            console.log(`Triangles after: ${getTriangles(document)}`);
        }

        // Generate the output GLB
        await io.write(outputPath, document);

        // Calculate size difference
        const rawStat = await fs.stat(inputPath);
        const compStat = await fs.stat(outputPath);
        console.log(`Compression done. Original: ${rawStat.size} bytes. Compressed: ${compStat.size} bytes`);

        // Send back the file
        res.download(outputPath, `${req.file.originalname.split('.glb')[0]}_compressed.glb`, async () => {
            // Cleanup on finish
            try {
                await fs.unlink(inputPath);
                await fs.unlink(outputPath);
            } catch (cleanupErr) {
                console.error("Cleanup error", cleanupErr);
            }
        });

    } catch (e) {
        console.error("Compression error:", e);
        res.status(500).send(`Error processing file: ${e.message}`);
    }
});

// For local dev, serve Vite app proxy
// Wait, we can serve standard public folder or use Vite proxy
// Let's just create an API and let Vite Dev Server proxy to it.
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
});
