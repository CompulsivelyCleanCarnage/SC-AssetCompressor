import { Viewer } from './viewer.js';

document.addEventListener('DOMContentLoaded', () => {
    const viewer = new Viewer('canvasContainer');
    
    // TAB NAVIGATION
    const tabOptimizer = document.getElementById('tabOptimizer');
    const tabGallery = document.getElementById('tabGallery');
    const optimizerUI = document.getElementById('optimizerUI');
    const galleryUI = document.getElementById('galleryUI');

    function resetAppForTab() {
        viewer.clearScene();
        sceneModels = [];
        updateOutlinerUI();
        statCompTris.innerText = '--';
        statCompSize.innerText = '--';
    }

    tabOptimizer.addEventListener('click', () => {
        tabOptimizer.classList.add('bg-blue-600', 'text-white', 'shadow-lg');
        tabOptimizer.classList.remove('text-slate-400');
        tabGallery.classList.remove('bg-blue-600', 'text-white', 'shadow-lg');
        tabGallery.classList.add('text-slate-400');
        optimizerUI.classList.remove('hidden');
        galleryUI.classList.add('hidden');
        resetAppForTab();
    });

    tabGallery.addEventListener('click', () => {
        tabGallery.classList.add('bg-blue-600', 'text-white', 'shadow-lg');
        tabGallery.classList.remove('text-slate-400');
        tabOptimizer.classList.remove('bg-blue-600', 'text-white', 'shadow-lg');
        tabOptimizer.classList.add('text-slate-400');
        galleryUI.classList.remove('hidden');
        optimizerUI.classList.add('hidden');
        resetAppForTab();
    });

    // UI ELEMENTS - SHARED & OPTIMIZER
    const canvasContainer = document.getElementById('canvasContainer');
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    const compressBtn = document.getElementById('compressBtn');
    const downloadBtn = document.getElementById('downloadBtn');
    
    const sliderDraco = document.getElementById('compressionLevel');
    const valDraco = document.getElementById('compressionValue');
    const sliderPoly = document.getElementById('simplifyLevel');
    const valPoly = document.getElementById('simplifyValue');
    const sliderQual = document.getElementById('textureQuality');
    const valQual = document.getElementById('qualityValue');
    
    const textureScale = document.getElementById('textureScale');
    const stripExtras = document.getElementById('stripExtras');
    const aggressiveQuant = document.getElementById('aggressiveQuant');
    
    const statCompSize = document.getElementById('statCompSize');
    const statCompTris = document.getElementById('statCompTris');
    
    const viewToggleBtn = document.getElementById('viewToggleBtn');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const loadingText = document.getElementById('loadingText');
    
    let currentRawFile = null;
    let urlRaw = null;
    let urlCompressed = null;
    let isShowingCompressed = true;

    // Sliders
    sliderDraco.addEventListener('input', (e) => valDraco.innerText = e.target.value);
    sliderPoly.addEventListener('input', (e) => valPoly.innerText = e.target.value + '%');
    sliderQual.addEventListener('input', (e) => valQual.innerText = e.target.value + '%');

    // Optimizer Uploads
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('border-blue-500'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('border-blue-500'));
    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('border-blue-500');
        if (e.dataTransfer.files.length) handleFileSelect(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length) handleFileSelect(e.target.files[0]);
    });

    async function handleFileSelect(file) {
        if (!file.name.toLowerCase().endsWith('.glb')) return alert('Select a .glb file');
        
        viewer.clearScene(); 
        sceneModels = [];
        currentRawFile = file;
        dropzone.querySelector('p').innerText = file.name;
        
        if (urlRaw) URL.revokeObjectURL(urlRaw);
        if (urlCompressed) URL.revokeObjectURL(urlCompressed);
        urlRaw = URL.createObjectURL(file);
        urlCompressed = null;
        
        statCompSize.innerText = formatBytes(file.size);
        statCompTris.innerText = '--';
        
        downloadBtn.hidden = true;
        viewToggleBtn.disabled = true;
        
        showLoading('Parsing model...');
        try {
            const res = await viewer.addModel(urlRaw, null, true, file.name); 
            statCompTris.innerText = formatNumber(res.polyCount);
            isShowingCompressed = false;
            sceneModels.push({ name: res.name });
            updateOutlinerUI();
            updateToggleUI();
        } catch(e) { 
            console.error(e);
            alert('Failed to load model.'); 
        }
        hideLoading();
    }

    compressBtn.addEventListener('click', async () => {
        if (!currentRawFile) return;
        const fd = new FormData();
        fd.append('model', currentRawFile);
        fd.append('compressionLevel', sliderDraco.value);
        fd.append('textureScale', textureScale.value);
        fd.append('textureQuality', sliderQual.value);
        fd.append('simplifyLevel', sliderPoly.value);
        fd.append('stripExtras', stripExtras.checked);
        fd.append('aggressiveQuant', aggressiveQuant.checked);
        
        showLoading('Compressing...');
        try {
            const res = await fetch('/api/compress', { method: 'POST', body: fd });
            if (!res.ok) throw new Error('Compression failed');
            
            const blob = await res.blob();
            statCompSize.innerText = formatBytes(blob.size);
            if (urlCompressed) URL.revokeObjectURL(urlCompressed);
            urlCompressed = URL.createObjectURL(blob);
            
            viewer.clearScene(); 
            sceneModels = [];
            const result = await viewer.addModel(urlCompressed, null, true, currentRawFile.name + ' (Optimized)');
            statCompTris.innerText = formatNumber(result.polyCount);
            downloadBtn.hidden = false;
            viewToggleBtn.disabled = false;
            isShowingCompressed = true;
            sceneModels.push({ name: result.name });
            updateOutlinerUI();
            updateToggleUI();
        } catch (e) { alert(e.message); }
        hideLoading();
    });

    downloadBtn.addEventListener('click', () => {
        if (!urlCompressed || !currentRawFile) return;
        const a = document.createElement('a');
        a.href = urlCompressed;
        a.download = currentRawFile.name.replace(/\.glb$/i, '_optimized.glb');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    });

    viewToggleBtn.addEventListener('click', async () => {
        if (!urlRaw || !urlCompressed) return;
        
        isShowingCompressed = !isShowingCompressed;
        viewToggleBtn.disabled = true;
        
        showLoading('Switching view...');
        try {
            await viewer.addModel(isShowingCompressed ? urlCompressed : urlRaw, null, true);
            updateToggleUI();
        } catch(e) { console.error('Failed to switch model view:', e); }
        finally {
            hideLoading();
            viewToggleBtn.disabled = false;
        }
    });

    function updateToggleUI() {
        const viewIndicator = document.getElementById('viewIndicator');
        const viewToggleText = document.getElementById('viewToggleText');
        if (isShowingCompressed) {
            viewToggleText.innerText = 'COMPRESSED VIEW';
            viewIndicator.className = 'w-1.5 h-1.5 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]';
        } else {
            viewToggleText.innerText = 'ORIGINAL VIEW';
            viewIndicator.className = 'w-1.5 h-1.5 rounded-full bg-slate-400';
        }
    }

    // GALLERY LOGIC
    const selectFolderBtn = document.getElementById('selectFolderBtn');
    const folderInput = document.getElementById('folderInput');
    const fileList = document.getElementById('fileList');
    const gallerySearch = document.getElementById('gallerySearch');
    const clearSceneBtn = document.getElementById('clearSceneBtn');

    let galleryFiles = []; // Array of { name, file }

    selectFolderBtn.addEventListener('click', async () => {
        if (window.showDirectoryPicker) {
            try {
                const dirHandle = await window.showDirectoryPicker();
                galleryFiles = [];
                fileList.innerHTML = '<div class="text-center py-5 text-slate-500 text-xs animate-pulse">Scanning...</div>';
                
                for await (const entry of dirHandle.values()) {
                    if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.glb')) {
                        const file = await entry.getFile();
                        galleryFiles.push({ name: entry.name, file });
                    }
                }
                renderFileList();
            } catch (e) { console.warn('Picker cancelled', e); }
        } else {
            folderInput.click();
        }
    });

    folderInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files);
        galleryFiles = files
            .filter(f => f.name.toLowerCase().endsWith('.glb'))
            .map(f => ({ name: f.name, file: f }));
        renderFileList();
    });

    function renderFileList() {
        const query = gallerySearch.value.toLowerCase();
        const filtered = galleryFiles.filter(f => f.name.toLowerCase().includes(query));
        
        if (filtered.length === 0) {
            fileList.innerHTML = '<div class="text-center py-10 text-slate-600 text-xs">No GLB files found</div>';
            return;
        }

        fileList.innerHTML = '';
        filtered.forEach((item, idx) => {
            const el = document.createElement('div');
            el.className = 'p-2 bg-slate-900/50 hover:bg-blue-600/20 border border-slate-800 rounded-lg cursor-grab active:cursor-grabbing group transition-all flex items-center gap-2';
            el.draggable = true;
            el.innerHTML = `
                <div class="w-6 h-6 bg-slate-800 rounded flex items-center justify-center text-[10px] text-slate-500 group-hover:text-blue-400">#${idx+1}</div>
                <div class="flex-1 truncate text-[11px] text-slate-300 group-hover:text-white font-medium">${item.name}</div>
            `;
            
            el.addEventListener('dragstart', (e) => {
                const url = URL.createObjectURL(item.file);
                e.dataTransfer.setData('modelUrl', url);
                e.dataTransfer.setData('fileName', item.name);
                e.dataTransfer.effectAllowed = 'move';
            });

            fileList.appendChild(el);
        });
    }

    gallerySearch.addEventListener('input', renderFileList);

    // OUTLINER LOGIC
    const sceneOutliner = document.getElementById('sceneOutliner');
    const toggleOutliner = document.getElementById('toggleOutliner');
    const outlinerContent = document.getElementById('outlinerContent');
    const outlinerList = document.getElementById('outlinerList');
    const outlinerCount = document.getElementById('outlinerCount');
    const outlinerIcon = document.getElementById('outlinerIcon');

    let sceneModels = []; // Array of { name }
    let isOutlinerOpen = false;

    toggleOutliner.addEventListener('click', () => {
        isOutlinerOpen = !isOutlinerOpen;
        if (isOutlinerOpen) {
            outlinerContent.classList.remove('hidden');
            setTimeout(() => {
                outlinerContent.classList.remove('opacity-0', 'scale-95', 'translate-y-2');
                outlinerIcon.classList.add('rotate-180');
            }, 10);
        } else {
            outlinerContent.classList.add('opacity-0', 'scale-95', 'translate-y-2');
            outlinerIcon.classList.remove('rotate-180');
            setTimeout(() => outlinerContent.classList.add('hidden'), 300);
        }
    });

    function updateOutlinerUI() {
        outlinerCount.innerText = sceneModels.length;
        if (sceneModels.length === 0) {
            outlinerList.innerHTML = '<div class="py-10 text-center text-slate-600 text-[10px] italic">No models in scene</div>';
            return;
        }

        outlinerList.innerHTML = '';
        sceneModels.forEach((m, idx) => {
            const el = document.createElement('div');
            el.className = 'group/item p-2 bg-white/5 hover:bg-blue-600/20 border border-white/5 rounded-xl cursor-pointer transition-all flex items-center gap-3 active:scale-[0.98]';
            el.innerHTML = `
                <div class="w-5 h-5 bg-slate-800 rounded-lg flex items-center justify-center text-[9px] text-slate-500 group-hover/item:text-blue-400 group-hover/item:bg-blue-600/10 transition-colors">${idx + 1}</div>
                <div class="flex-1 truncate text-[10px] text-slate-300 group-hover/item:text-white font-medium">${m.name}</div>
                <div class="opacity-0 group-hover/item:opacity-100 transition-opacity">
                    <div class="w-1.5 h-1.5 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]"></div>
                </div>
            `;
            el.addEventListener('click', () => {
                const isSelected = el.classList.contains('ring-1');
                Array.from(outlinerList.children).forEach(child => child.classList.remove('ring-1', 'ring-blue-500/50', 'bg-blue-600/10'));
                
                if (isSelected) {
                    viewer.selectModelByIndex(-1);
                } else {
                    el.classList.add('ring-1', 'ring-blue-500/50', 'bg-blue-600/10');
                    viewer.selectModelByIndex(idx);
                }
            });
            outlinerList.appendChild(el);
        });

        outlinerList.scrollTop = outlinerList.scrollHeight;
        if (!isOutlinerOpen && sceneModels.length === 1) {
            toggleOutliner.click();
        }
    }

    // CANVAS DROP HANDLER
    canvasContainer.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    });

    canvasContainer.addEventListener('drop', async (e) => {
        e.preventDefault();
        const url = e.dataTransfer.getData('modelUrl');
        const name = e.dataTransfer.getData('fileName');
        if (!url) return;

        showLoading(`Placing ${name}...`);
        try {
            const res = await viewer.addModel(url, { x: e.clientX, y: e.clientY }, false, name);
            statCompTris.innerText = formatNumber(res.polyCount);
            sceneModels.push({ name: res.name });
            updateOutlinerUI();
        } catch(e) { console.error(e); }
        hideLoading();
    });

    clearSceneBtn.addEventListener('click', () => {
        viewer.clearScene();
        sceneModels = [];
        updateOutlinerUI();
        statCompTris.innerText = '--';
        statCompSize.innerText = '--';
    });

    // HELPERS
    function showLoading(msg) {
        loadingText.innerText = msg;
        loadingOverlay.classList.remove('hidden');
        void loadingOverlay.offsetWidth;
        loadingOverlay.classList.add('opacity-100');
    }
    
    function hideLoading() {
        loadingOverlay.classList.remove('opacity-100');
        setTimeout(() => loadingOverlay.classList.add('hidden'), 300);
    }

    function formatBytes(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024, sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    function formatNumber(num) {
        return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }
});
