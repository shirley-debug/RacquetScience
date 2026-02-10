// Global variables
let gripData = [];
let racquetData = [];
let handData = [];
let painData = [];
let strokes = [];
let videoDuration = 30.096733; // Updated for outdoor cross-court video
let gripChart, racquetChart, handChart, kinematicChart;
let kinematicEfficiencyData = [];
let globalHeatmapMin = 0;
let globalHeatmapMax = 0;
let heatMapWindowStart = 0;
let heatMapWindowDuration = 5;
let heatmapWindowGridData = [];
let heatMapGripChart = null;
let heatMapKinematicChart = null;
let heatMapGripYMin = 0;
let heatMapGripYMax = 300;
let sessionsConfig = null;
let currentSession = null;
let sessionBasePath = '';
let calibrationData = [];
let gripYAxisMode = 'N'; // current mode used by getGripY (set per chart when building/updating)
let preSessionMaxGripAvg = null; // average of pre-session calibration trials (for % max grip)
let allSessionsMetrics = null; // cached for All Sessions Summary when grip Y-axis changes
// Per-chart Y-axis mode (each dropdown only affects its own chart/section)
let mainGripYAxisMode = 'N';
let summaryGripByTypeYAxisMode = 'N';
let summaryGripTrendsYAxisMode = 'N';
let summaryGripByPainYAxisMode = 'N';
let zoomGripYAxisMode = 'N';
let allSessionsGripYAxisMode = 'N';

// Y-axis unit: convert force (N) to display value. divisor = session's pre avg (for All Sessions); omit for current session. Pass null to skip conversion for that session.
function getGripY(valueN, divisor) {
    if (gripYAxisMode !== 'percent') return valueN;
    if (arguments.length >= 2 && (divisor == null || divisor <= 0)) return valueN;
    const div = divisor !== undefined && divisor !== null && divisor > 0 ? divisor : preSessionMaxGripAvg;
    if (div == null || div <= 0) return valueN;
    return (valueN / div) * 100;
}
function getGripYAxisLabel() {
    return gripYAxisMode === 'percent' ? '% max grip' : 'Force (N)';
}

function updateGripYAxisDropdownState(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const percentOpt = Array.from(sel.options).find(o => o.value === 'percent');
    if (percentOpt) {
        percentOpt.disabled = !(preSessionMaxGripAvg != null && preSessionMaxGripAvg > 0);
        const currentMode = sel.value;
        if (percentOpt.disabled && currentMode === 'percent') {
            sel.value = 'N';
        }
    }
}

function updateMainGripChartOnly() {
    gripYAxisMode = mainGripYAxisMode;
    if (gripChart?.data?.datasets && gripChart.data.datasets.length >= 2) {
        const dataSet = gripChart.data.datasets[0];
        dataSet.label = getGripYAxisLabel();
        dataSet.data = downsampleData(gripData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: getGripY(d.grip_force_N) }));
        if (gripChart.options.scales && gripChart.options.scales.y) gripChart.options.scales.y.title.text = getGripYAxisLabel();
        gripChart.update('none');
    }
    updatePlayhead(lastPlayheadSeconds);
}

function setupMainGripYAxisDropdown() {
    const sel = document.getElementById('mainGripYAxisSelect');
    if (!sel) return;
    sel.value = mainGripYAxisMode;
    updateGripYAxisDropdownState('mainGripYAxisSelect');
    sel.addEventListener('change', () => {
        mainGripYAxisMode = sel.value === 'percent' ? 'percent' : 'N';
        updateGripYAxisDropdownState('mainGripYAxisSelect');
        updateMainGripChartOnly();
    });
}

function setupSummaryGripYAxisDropdowns() {
    const selByType = document.getElementById('summaryGripByTypeYAxisSelect');
    if (selByType) {
        selByType.value = summaryGripByTypeYAxisMode;
        updateGripYAxisDropdownState('summaryGripByTypeYAxisSelect');
        selByType.addEventListener('change', () => {
            summaryGripByTypeYAxisMode = selByType.value === 'percent' ? 'percent' : 'N';
            updateGripYAxisDropdownState('summaryGripByTypeYAxisSelect');
            calculateAndDisplaySummary();
        });
    }
    const selTrends = document.getElementById('summaryGripTrendsYAxisSelect');
    if (selTrends) {
        selTrends.value = summaryGripTrendsYAxisMode;
        updateGripYAxisDropdownState('summaryGripTrendsYAxisSelect');
        selTrends.addEventListener('change', () => {
            summaryGripTrendsYAxisMode = selTrends.value === 'percent' ? 'percent' : 'N';
            updateGripYAxisDropdownState('summaryGripTrendsYAxisSelect');
            calculateAndDisplaySummary();
        });
    }
    const selByPain = document.getElementById('summaryGripByPainYAxisSelect');
    if (selByPain) {
        selByPain.value = summaryGripByPainYAxisMode;
        updateGripYAxisDropdownState('summaryGripByPainYAxisSelect');
        selByPain.addEventListener('change', () => {
            summaryGripByPainYAxisMode = selByPain.value === 'percent' ? 'percent' : 'N';
            updateGripYAxisDropdownState('summaryGripByPainYAxisSelect');
            calculateAndDisplaySummary();
        });
    }
}

function setupSummarySectionToggles() {
    const pairs = [
        ['summaryShowStrokeDist', 'summarySectionStrokeDist'],
        ['summaryShowGripByType', 'summarySectionGripByType'],
        ['summaryShowEfficiencyTrends', 'summarySectionEfficiencyTrends'],
        ['summaryShowGripTrends', 'summarySectionGripTrends'],
        ['summaryShowEfficiencyByPain', 'summarySectionEfficiencyByPain']
    ];
    pairs.forEach(([checkboxId, sectionId]) => {
        const cb = document.getElementById(checkboxId);
        const section = document.getElementById(sectionId);
        if (!cb || !section) return;
        cb.addEventListener('change', () => {
            section.style.display = cb.checked ? 'block' : 'none';
        });
    });
}

function updateZoomGripChartOnly() {
    if (!heatMapGripChart?.data?.datasets || typeof heatMapWindowStart === 'undefined' || typeof heatMapWindowDuration === 'undefined') return;
    gripYAxisMode = zoomGripYAxisMode;
    const startSec = heatMapWindowStart;
    const durationSec = heatMapWindowDuration;
    const gripFiltered = gripData.filter(d => {
        const t = d.timestamp_ms / 1000;
        return t >= startSec && t <= startSec + durationSec;
    });
    if (gripFiltered.length === 0) return;
    const gripYMin = Math.min(...gripFiltered.map(d => getGripY(d.grip_force_N)));
    const gripYMax = Math.max(...gripFiltered.map(d => getGripY(d.grip_force_N)));
    const gripYRange = gripYMax - gripYMin || 1;
    heatMapGripChart.data.datasets[0].data = [
        { x: startSec, y: gripYMin - gripYRange * 0.1 },
        { x: startSec, y: gripYMax + gripYRange * 0.1 }
    ];
    heatMapGripChart.data.datasets[1].label = getGripYAxisLabel();
    heatMapGripChart.data.datasets[1].data = gripFiltered.map(d => ({ x: d.timestamp_ms / 1000, y: getGripY(d.grip_force_N) }));
    if (heatMapGripChart.options.scales && heatMapGripChart.options.scales.y) heatMapGripChart.options.scales.y.title.text = getGripYAxisLabel();
    heatMapGripChart.update('none');
}

function setupZoomGripYAxisDropdown() {
    const sel = document.getElementById('zoomGripYAxisSelect');
    if (!sel) return;
    sel.value = zoomGripYAxisMode;
    updateGripYAxisDropdownState('zoomGripYAxisSelect');
    sel.addEventListener('change', () => {
        zoomGripYAxisMode = sel.value === 'percent' ? 'percent' : 'N';
        updateGripYAxisDropdownState('zoomGripYAxisSelect');
        updateZoomGripChartOnly();
    });
}

function setupAllSessionsGripYAxisDropdown() {
    const sel = document.getElementById('allSessionsGripYAxisSelect');
    if (!sel) return;
    sel.value = allSessionsGripYAxisMode;
    updateGripYAxisDropdownState('allSessionsGripYAxisSelect');
    sel.addEventListener('change', () => {
        allSessionsGripYAxisMode = sel.value === 'percent' ? 'percent' : 'N';
        updateGripYAxisDropdownState('allSessionsGripYAxisSelect');
        if (allSessionsMetrics && allSessionsMetrics.length > 0) createAllSessionsCharts(allSessionsMetrics);
    });
}

// Register annotation plugin if available (wait for Chart.js to be ready)
function registerAnnotationPlugin() {
    if (typeof Chart !== 'undefined' && typeof ChartAnnotation !== 'undefined') {
        Chart.register(ChartAnnotation);
        console.log('Chart annotation plugin registered');
        return true;
    }
    return false;
}

const PLAYHEAD_ID = 'playhead';
let pendingPlayheadRAF = null;
let lastPlayheadSeconds = 0;
let isManualSeek = false;
let manualSeekTime = 0;

// Helper function to downsample data for charts (prevents rendering too many points)
function downsampleData(data, maxPoints = 5000) {
    if (data.length <= maxPoints) return data;
    const step = Math.ceil(data.length / maxPoints);
    const downsampled = [];
    for (let i = 0; i < data.length; i += step) {
        downsampled.push(data[i]);
    }
    // Always include the last point
    if (downsampled[downsampled.length - 1] !== data[data.length - 1]) {
        downsampled.push(data[data.length - 1]);
    }
    return downsampled;
}

// Update status message
function updateStatus(message, isError = false) {
    const statusDiv = document.getElementById('statusMessage');
    const statusText = document.getElementById('statusText');
    if (statusDiv && statusText) {
        statusDiv.style.display = 'block';
        statusDiv.style.background = isError ? '#ffebee' : '#e8f5e9';
        statusText.textContent = message;
    }
    console.log(message);
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
    try {
        updateStatus('Loading sessions...');
        await loadSessionsConfig();
        setupSessionSelector();
        setupMainGripYAxisDropdown();
        setupSummaryGripYAxisDropdowns();
        setupSummarySectionToggles();
        setupZoomGripYAxisDropdown();
        setupAllSessionsGripYAxisDropdown();
        const defaultSessionId = sessionsConfig.defaultSession || sessionsConfig.sessions[0]?.id;
        if (defaultSessionId) {
            await switchSession(defaultSessionId);
        }
    } catch (error) {
        console.error('Error initializing app:', error);
        updateStatus('Error: ' + error.message, true);
        alert('Error loading app: ' + error.message);
    }
});

// Load sessions configuration
async function loadSessionsConfig() {
    try {
        const response = await fetch('sessions.json');
        sessionsConfig = await response.json();
        console.log('Loaded sessions config:', sessionsConfig);
    } catch (error) {
        console.error('Error loading sessions.json:', error);
        // Fallback: create default config
        sessionsConfig = {
            sessions: [{
                id: 'default',
                name: 'Default Session',
                folder: '',
                video: 'Tennis Shot Side-View and Top-View Data Set for Player Analysis in Tennis/Outdoor Field/Cross-court Shot/Side-View/merged_sideview.mp4'
            }],
            defaultSession: 'default'
        };
    }
}

// Setup session selector dropdown
function setupSessionSelector() {
    const selector = document.getElementById('sessionSelector');
    if (!selector || !sessionsConfig) return;
    
    selector.innerHTML = '';
    sessionsConfig.sessions.forEach(session => {
        const option = document.createElement('option');
        option.value = session.id;
        option.textContent = session.name;
        selector.appendChild(option);
    });
    
    // Set default session
    const defaultId = sessionsConfig.defaultSession || sessionsConfig.sessions[0]?.id;
    if (defaultId) {
        selector.value = defaultId;
    }
    
    // Handle session change
    selector.addEventListener('change', async (e) => {
        const sessionId = e.target.value;
        if (sessionId) {
            updateStatus('Switching session...');
            try {
                await switchSession(sessionId);
            } catch (error) {
                console.error('Error switching session:', error);
                updateStatus('Error switching session: ' + error.message, true);
            }
        }
    });
}

// Switch to a different session
async function switchSession(sessionId) {
    const session = sessionsConfig.sessions.find(s => s.id === sessionId);
    if (!session) {
        throw new Error(`Session ${sessionId} not found`);
    }
    
    currentSession = session;
    sessionBasePath = session.folder || '';
    
    updateStatus('Loading data...');
    
    // Update video source
    const video = document.getElementById('videoPlayer');
    const videoSource = document.getElementById('videoSource');
    if (video && videoSource && session.video) {
        videoSource.src = session.video + '?v=' + Date.now();
        video.load();
    }
    
    // Load data from session folder
    await loadData();
    
    updateStatus('Data loaded, initializing charts...');
    
    // Destroy existing charts before reinitializing
    destroyCharts();
    
    // Reinitialize everything
    initializeVideo();
    initializeCharts();
    displayStrokes();
    addStrokeMarkers();
    addPainMarkers();
    displayPainNotes();
    displayCalibration();
    setupTabs();
    calculateAndDisplaySummary();
    
    // Ensure playhead is visible
    if (video) {
        updatePlayhead(video.currentTime || 0);
    }
    
    updateStatus('Session loaded successfully!');
    setTimeout(() => {
        const statusDiv = document.getElementById('statusMessage');
        if (statusDiv) statusDiv.style.display = 'none';
    }, 3000);
}

// Load CSV data
async function loadData() {
    try {
        // Determine base path for data files
        const dataPath = sessionBasePath ? `${sessionBasePath}/` : '';
        
        // Load grip force total (sum per timestamp) - small file, fast; heat map loads grid on demand
        // Fallback to grid CSV for sessions that don't have grip_force_total.csv yet
        const gripTotalResponse = await fetch(`${dataPath}grip_force_total.csv`);
        if (gripTotalResponse.ok) {
            const gripTotalText = await gripTotalResponse.text();
            gripData = parseCSV(gripTotalText, ['timestamp_ms', 'grip_force_N']);
            gripData.sort((a, b) => a.timestamp_ms - b.timestamp_ms);
            console.log(`Loaded ${gripData.length} grip force points from grip_force_total.csv`);
        } else {
            const gripGridResponse = await fetch(`${dataPath}grip_force_grid_data.csv`);
            if (!gripGridResponse.ok) throw new Error('Failed to load grip force data');
            const gripGridText = await gripGridResponse.text();
            const gripGridData = parseCSV(gripGridText, ['timestamp_ms', 'row', 'column', 'grip_force_N']);
            const gripForceMap = new Map();
            gripGridData.forEach(row => {
                const timestamp = row.timestamp_ms;
                if (!gripForceMap.has(timestamp)) gripForceMap.set(timestamp, []);
                gripForceMap.get(timestamp).push(row.grip_force_N);
            });
            gripData = [];
            gripForceMap.forEach((forces, timestamp) => {
                gripData.push({ timestamp_ms: timestamp, grip_force_N: forces.reduce((s, f) => s + f, 0) });
            });
            gripData.sort((a, b) => a.timestamp_ms - b.timestamp_ms);
            console.log(`Computed ${gripData.length} grip force points from grid (fallback)`);
        }

        // Load racquet IMU data - REQUIRED
        const racquetResponse = await fetch(`${dataPath}racquet_imu_data.csv`);
        const racquetText = await racquetResponse.text();
        racquetData = parseCSV(racquetText, ['timestamp_ms', 'accel_x_mps2', 'accel_y_mps2', 'accel_z_mps2']);
        
        // Load hand IMU data - REQUIRED
        const handResponse = await fetch(`${dataPath}hand_imu_data.csv`);
        const handText = await handResponse.text();
        handData = parseCSV(handText, ['timestamp_ms', 'accel_x_mps2', 'accel_y_mps2', 'accel_z_mps2']);

        // Load stroke data - REQUIRED (time in seconds, type as string)
        const strokeResponse = await fetch(`${dataPath}stroke_data.csv`);
        const strokeText = await strokeResponse.text();
        const strokeData = parseCSV(strokeText, ['time', 'type'], ['type']);
        strokes = strokeData.map(s => ({
            time: parseFloat(s.time),
            type: s.type,
            originalEstimate: parseFloat(s.time)
        }));
        strokes.sort((a, b) => a.time - b.time);
        console.log(`Loaded ${strokes.length} strokes from CSV`);
        
        // Load pain data - OPTIONAL (may not exist, time in seconds, level as integer)
        try {
            const painResponse = await fetch(`${dataPath}pain_data.csv`);
            const painText = await painResponse.text();
            const painDataRaw = parseCSV(painText, ['timestamp_ms', 'pain_level']);
            painData = painDataRaw.map(p => ({
                timestamp_ms: parseInt(p.timestamp_ms),
                pain_level: parseInt(p.pain_level)
            }));
            console.log(`Loaded ${painData.length} pain notes from CSV`);
        } catch (error) {
            console.warn('No pain_data.csv found, continuing without pain data');
            painData = [];
        }

        // Load kinematic efficiency data - OPTIONAL
        try {
            const kinematicUrl = `${dataPath}kinematic_efficiency_data.csv`;
            console.log('[DEBUG] Fetching kinematic efficiency:', kinematicUrl);
            const kinematicResponse = await fetch(kinematicUrl);
            console.log('[DEBUG] Kinematic response ok=', kinematicResponse.ok, 'status=', kinematicResponse.status);
            const kinematicText = await kinematicResponse.text();
            console.log('[DEBUG] Kinematic CSV length=', kinematicText.length, 'first 200 chars:', kinematicText.substring(0, 200));
            kinematicEfficiencyData = parseCSV(kinematicText, ['stroke_index', 'time', 'type', 'backswing_end', 'peak_velocity_time', 'impact_time', 'ipd', 'ttpv', 'kinematic_efficiency_percent'], ['type']);
            console.log('[DEBUG] Parsed kinematic rows=', kinematicEfficiencyData.length);
            if (kinematicEfficiencyData.length > 0) {
                console.log('[DEBUG] First kinematic row keys:', Object.keys(kinematicEfficiencyData[0]), 'sample:', JSON.stringify(kinematicEfficiencyData[0]));
            }
            console.log(`Loaded ${kinematicEfficiencyData.length} kinematic efficiency measurements from CSV`);
        } catch (error) {
            console.warn('[DEBUG] Kinematic load error:', error);
            console.warn('No kinematic_efficiency_data.csv found, continuing without kinematic efficiency data');
            kinematicEfficiencyData = [];
        }

        // Load calibration (max grip strength pre/post, 3 trials each) - OPTIONAL
        try {
            const calResponse = await fetch(`${dataPath}calibration.csv`);
            if (calResponse.ok) {
                const calText = await calResponse.text();
                calibrationData = parseCSV(calText, ['phase', 'trial', 'sum'], ['phase']);
                const preTrials = calibrationData.filter(r => String(r.phase).toLowerCase() === 'pre');
                preSessionMaxGripAvg = preTrials.length
                    ? preTrials.reduce((s, r) => s + parseFloat(r.sum), 0) / preTrials.length
                    : null;
                console.log(`Loaded ${calibrationData.length} calibration trials, pre avg=${preSessionMaxGripAvg}`);
            } else {
                calibrationData = [];
                preSessionMaxGripAvg = null;
            }
        } catch (e) {
            console.warn('No calibration.csv found, continuing without calibration data');
            calibrationData = [];
            preSessionMaxGripAvg = null;
        }
        updateGripYAxisDropdownState('mainGripYAxisSelect');
        updateGripYAxisDropdownState('summaryGripByTypeYAxisSelect');
        updateGripYAxisDropdownState('summaryGripTrendsYAxisSelect');
        updateGripYAxisDropdownState('summaryGripByPainYAxisSelect');
        updateGripYAxisDropdownState('zoomGripYAxisSelect');
        updateGripYAxisDropdownState('allSessionsGripYAxisSelect');

        console.log('Data loaded:', {
            grip: gripData.length,
            racquet: racquetData.length,
            hand: handData.length,
            strokes: strokes.length,
            pain: painData.length
        });
        
        if (gripData.length === 0 || racquetData.length === 0 || handData.length === 0 || strokes.length === 0) {
            throw new Error('Failed to load required data - one or more files are empty');
        }
    } catch (error) {
        console.error('Error loading data:', error);
        throw error;
    }
}

// Parse CSV text
function parseCSV(text, columns, stringColumns = []) {
    const lines = text.trim().split('\n');
    const data = [];
    
    for (let i = 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue; // Skip empty lines
        
        const values = lines[i].split(',');
        if (values.length !== columns.length) {
            console.warn(`Line ${i} has ${values.length} values, expected ${columns.length}`);
            continue;
        }
        
        const obj = {};
        columns.forEach((col, idx) => {
            if (stringColumns.includes(col)) {
                // Keep as string
                obj[col] = values[idx].trim();
            } else {
                // Parse as number
                const val = parseFloat(values[idx]);
                if (isNaN(val)) {
                    console.warn(`Invalid value at line ${i}, column ${col}: ${values[idx]}`);
                }
                obj[col] = val;
            }
        });
        data.push(obj);
    }
    
    console.log(`Parsed ${data.length} rows from CSV`);
    return data;
}

// Initialize video player
function initializeVideo() {
    const video = document.getElementById('videoPlayer');

    // Update playhead when video time changes
    video.addEventListener('timeupdate', () => {
        const currentTime = video.currentTime;
        // Update chart playheads
        updateChartCursors(currentTime * 1000);
    });
    
    // Handle seeking (including native video controls)
    video.addEventListener('seeking', () => {
        console.log(`[seeking] User is seeking to: ${video.currentTime.toFixed(3)}s`);
        // Update playhead immediately when user starts seeking
        updateChartCursors(video.currentTime * 1000);
    });
    
    video.addEventListener('seeked', () => {
        console.log(`[seeked] Seek completed at: ${video.currentTime.toFixed(3)}s`);
        // Update playhead when seek completes
        updateChartCursors(video.currentTime * 1000);
    });
    
    // Debug: log all state changes
    video.addEventListener('loadstart', () => console.log('[loadstart] Video loading...'));
    video.addEventListener('loadeddata', () => console.log('[loadeddata] Video data loaded'));
    video.addEventListener('canplay', () => console.log('[canplay] Video can play'));
    video.addEventListener('play', () => console.log('[play] Video playing'));
    video.addEventListener('pause', () => console.log('[pause] Video paused'));
    video.addEventListener('ended', () => console.log('[ended] Video ended'));
    video.addEventListener('error', (e) => console.error('[error] Video error:', e));
    
    setupSpeedControls(video, 'mainVideoSpeedSelect', 'mainVideoSpeedInput', 'mainVideoSpeedDisplay');
    
    // Auto-play when video is ready (optional - you can remove this if you don't want auto-play)
    video.addEventListener('loadedmetadata', () => {
        if (video.duration > 0 && isFinite(video.duration)) {
            videoDuration = video.duration;
            console.log('[loadedmetadata] Video loaded, duration:', videoDuration, 'src:', video.currentSrc);
            const timeAxis = getTimeAxisRange();
            [gripChart, racquetChart, handChart].forEach(chart => {
                if (chart && chart.options.scales && chart.options.scales.x) {
                    chart.options.scales.x.min = timeAxis.min;
                    chart.options.scales.x.max = timeAxis.max;
                    chart.update('none');
                }
            });
            if (kinematicChart?.data?.datasets && kinematicChart.options?.scales?.x) {
                const effDataset = kinematicChart.data.datasets.find(d => d.label && d.label.startsWith('Kinematic Efficiency'));
                const dataX = (effDataset?.data || []).map(p => p.x);
                kinematicChart.options.scales.x.min = timeAxis.min;
                kinematicChart.options.scales.x.max = Math.max(timeAxis.max, ...dataX);
                kinematicChart.update('none');
            }
        }
    });
}

// Detect strokes from acceleration data
function detectStrokes() {
    if (!racquetData || racquetData.length === 0) {
        console.warn('No racquet data available for stroke detection');
        strokes = [];
        displayStrokes();
        return;
    }

    // Detect strokes by finding peaks in acceleration magnitude
    const accelMagnitudes = [];
    for (let i = 0; i < racquetData.length; i++) {
        const accel = Math.sqrt(
            Math.pow(racquetData[i].accel_x_mps2, 2) +
            Math.pow(racquetData[i].accel_y_mps2, 2) +
            Math.pow(racquetData[i].accel_z_mps2, 2)
        );
        accelMagnitudes.push({
            time: racquetData[i].timestamp_ms / 1000,
            magnitude: accel,
            data: racquetData[i]
        });
    }

    // Find peaks (local maxima above threshold)
    const threshold = 15; // m/s² - minimum acceleration to be considered a stroke
    const minTimeBetweenStrokes = 0.5; // seconds - minimum time between strokes
    const peaks = [];
    
    for (let i = 1; i < accelMagnitudes.length - 1; i++) {
        const prev = accelMagnitudes[i - 1].magnitude;
        const curr = accelMagnitudes[i].magnitude;
        const next = accelMagnitudes[i + 1].magnitude;
        
        // Check if this is a local maximum above threshold
        if (curr > threshold && curr > prev && curr > next) {
            // Check if it's far enough from the last peak
            if (peaks.length === 0 || (accelMagnitudes[i].time - peaks[peaks.length - 1].time) >= minTimeBetweenStrokes) {
                peaks.push(accelMagnitudes[i]);
            }
        }
    }

    // Randomly assign stroke types (forehand, backhand, serve)
    const strokeTypes = ['forehand', 'backhand', 'serve'];
    strokes = peaks.map(peak => ({
        time: peak.time,
        type: strokeTypes[Math.floor(Math.random() * strokeTypes.length)],
        originalEstimate: peak.time
    }));

    // Limit to reasonable number of strokes (max 30 for this video)
    if (strokes.length > 30) {
        // Keep the strokes with highest acceleration
        strokes.sort((a, b) => {
            const aIdx = accelMagnitudes.findIndex(p => Math.abs(p.time - a.time) < 0.01);
            const bIdx = accelMagnitudes.findIndex(p => Math.abs(p.time - b.time) < 0.01);
            return accelMagnitudes[bIdx].magnitude - accelMagnitudes[aIdx].magnitude;
        });
        strokes = strokes.slice(0, 30);
        strokes.sort((a, b) => a.time - b.time);
    }

    console.log(`Detected ${strokes.length} strokes from acceleration data`);
    displayStrokes();
}

function lowerBoundByTimestampMs(arr, targetMs) {
    // first index with timestamp_ms >= targetMs
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid].timestamp_ms < targetMs) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function upperBoundByTimestampMs(arr, targetMs) {
    // last index with timestamp_ms <= targetMs
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid].timestamp_ms <= targetMs) lo = mid + 1;
        else hi = mid;
    }
    return Math.max(0, lo - 1);
}

// Display stroke list
function displayStrokes() {
    const strokeList = document.getElementById('strokeList');
    strokeList.innerHTML = '';

    if (!strokes || strokes.length === 0) {
        const empty = document.createElement('div');
        empty.style.color = '#8a6d3b';
        empty.style.fontWeight = '600';
        empty.textContent = 'No strokes detected yet.';
        strokeList.appendChild(empty);
        return;
    }

    const video = document.getElementById('videoPlayer');

    strokes.forEach((stroke) => {
        const chip = document.createElement('div');
        chip.className = `stroke-chip ${stroke.type}`;
        chip.title = 'Tap to jump video to this stroke';

        const timeDiv = document.createElement('div');
        timeDiv.className = 'stroke-time';
        const refinedNote = Math.abs(stroke.time - stroke.originalEstimate) > 0.05
          ? ` (from ~${stroke.originalEstimate.toFixed(1)}s)`
          : '';
        timeDiv.textContent = `${stroke.time.toFixed(3)}s${refinedNote}`;

        const typeDiv = document.createElement('div');
        typeDiv.className = `stroke-type ${stroke.type}`;
        typeDiv.textContent = stroke.type;

        chip.appendChild(timeDiv);
        chip.appendChild(typeDiv);

        chip.addEventListener('click', () => {
            if (video) video.currentTime = stroke.time;
        });

        strokeList.appendChild(chip);
    });
}

// Destroy existing charts
function destroyCharts() {
    if (gripChart) {
        gripChart.destroy();
        gripChart = null;
    }
    if (racquetChart) {
        racquetChart.destroy();
        racquetChart = null;
    }
    if (handChart) {
        handChart.destroy();
        handChart = null;
    }
    if (kinematicChart) {
        kinematicChart.destroy();
        kinematicChart = null;
    }
    console.log('Charts destroyed');
}

// X-axis range for time-based charts: 0 to video duration + ~1% padding
function getTimeAxisRange() {
    const pad = Math.max(videoDuration * 0.01, 0.5);
    return { min: 0, max: videoDuration + pad };
}

// Initialize charts
function initializeCharts() {
    if (gripData.length === 0 || racquetData.length === 0 || handData.length === 0) {
        console.error('Cannot initialize charts - data not loaded');
        return;
    }
    
    const timeAxis = getTimeAxisRange();
    
    // Grip Force Chart (uses this section's dropdown only)
    gripYAxisMode = mainGripYAxisMode;
    const gripCtx = document.getElementById('gripChart').getContext('2d');
    
    // Find min/max values for playhead line
    // Use loop instead of spread to avoid stack overflow
    let gripYMin = gripData[0]?.grip_force_N ?? 0;
    let gripYMax = gripData[0]?.grip_force_N ?? 0;
    for (let i = 1; i < gripData.length; i++) {
        const force = gripData[i].grip_force_N;
        if (force < gripYMin) gripYMin = force;
        if (force > gripYMax) gripYMax = force;
    }
    const gripYRange = gripYMax - gripYMin;
    
    const gripChartConfig = {
        type: 'line',
        data: {
            datasets: [{
                label: getGripYAxisLabel(),
                data: downsampleData(gripData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: getGripY(d.grip_force_N) })),
                borderColor: '#3498db',
                backgroundColor: 'rgba(52, 152, 219, 0.1)',
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.25,
                order: 1
            }, {
                label: 'now',
                data: [
                    { x: 0, y: getGripY(gripYMin) - (getGripY(gripYMax) - getGripY(gripYMin)) * 0.1 },
                    { x: 0, y: getGripY(gripYMax) + (getGripY(gripYMax) - getGripY(gripYMin)) * 0.1 }
                ],
                borderColor: '#000',
                backgroundColor: 'transparent',
                borderWidth: 3,
                pointRadius: 0,
                tension: 0,
                order: 0,
                segment: {
                    borderColor: (ctx) => '#000'
                }
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            aspectRatio: 3,
            scales: {
                x: {
                    type: 'linear',
                    min: timeAxis.min,
                    max: timeAxis.max,
                    title: {
                        display: true,
                        text: 'Time (s)'
                    }
                },
                y: {
                    title: {
                        display: true,
                        text: getGripYAxisLabel()
                    }
                }
            },
            plugins: {
                legend: {
                    display: true,
                    labels: {
                        filter: (item, chart) => {
                            if (!chart?.data?.datasets) return true;
                            const label = chart.data.datasets[item.datasetIndex]?.label || '';
                            return label !== 'now';
                        }
                    }
                },
                annotation: {
                    annotations: {}
                }
            },
            onClick: (event, elements, chart) => {
                if (event && event.native) {
                    event.native.preventDefault();
                    event.native.stopPropagation();
                }
                handleChartClick(event, elements, chart);
            }
        }
    };
    
    gripChart = new Chart(gripCtx, gripChartConfig);

    // Racquet IMU Chart
    const racquetCtx = document.getElementById('racquetChart').getContext('2d');
    
    // Find min/max values for playhead line (use loop to avoid stack overflow)
    let racquetYMin = racquetData[0]?.accel_x_mps2 ?? 0;
    let racquetYMax = racquetData[0]?.accel_x_mps2 ?? 0;
    for (let i = 0; i < racquetData.length; i++) {
        const x = racquetData[i].accel_x_mps2;
        const y = racquetData[i].accel_y_mps2;
        const z = racquetData[i].accel_z_mps2;
        if (x < racquetYMin) racquetYMin = x;
        if (y < racquetYMin) racquetYMin = y;
        if (z < racquetYMin) racquetYMin = z;
        if (x > racquetYMax) racquetYMax = x;
        if (y > racquetYMax) racquetYMax = y;
        if (z > racquetYMax) racquetYMax = z;
    }
    const racquetYRange = racquetYMax - racquetYMin;

    const racquetChartConfig = {
        type: 'line',
        data: {
            datasets: [
                {
                    label: 'Accel X',
                    data: downsampleData(racquetData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_x_mps2 })),
                    borderColor: '#fa8072',
                    backgroundColor: 'rgba(250, 128, 114, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'Accel Y',
                    data: downsampleData(racquetData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_y_mps2 })),
                    borderColor: '#00ced1',
                    backgroundColor: 'rgba(0, 206, 209, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'Accel Z',
                    data: downsampleData(racquetData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_z_mps2 })),
                    borderColor: '#ffa500',
                    backgroundColor: 'rgba(255, 165, 0, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'now',
                    data: [
                        { x: 0, y: racquetYMin - racquetYRange * 0.1 },
                        { x: 0, y: racquetYMax + racquetYRange * 0.1 }
                    ],
                    borderColor: '#000',
                    backgroundColor: 'transparent',
                    borderWidth: 3,
                    pointRadius: 0,
                    tension: 0,
                    order: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            aspectRatio: 3,
            scales: {
                x: {
                    type: 'linear',
                    min: timeAxis.min,
                    max: timeAxis.max,
                    title: {
                        display: true,
                        text: 'Time (s)'
                    }
                },
                y: {
                    title: {
                        display: true,
                        text: 'Acceleration (m/s²)'
                    }
                }
            },
            plugins: {
                legend: {
                    display: true
                },
                annotation: {
                    annotations: {}
                }
            },
            onClick: (event, elements, chart) => {
                if (event && event.native) {
                    event.native.preventDefault();
                    event.native.stopPropagation();
                }
                handleChartClick(event, elements, chart);
            }
        }
    };
    
    racquetChart = new Chart(racquetCtx, racquetChartConfig);

    // Hand IMU Chart
    const handCtx = document.getElementById('handChart').getContext('2d');
    
    // Find min/max values for playhead line
    // Find min/max values for playhead line (use loop to avoid stack overflow)
    let handYMin = handData[0]?.accel_x_mps2 ?? 0;
    let handYMax = handData[0]?.accel_x_mps2 ?? 0;
    for (let i = 0; i < handData.length; i++) {
        const x = handData[i].accel_x_mps2;
        const y = handData[i].accel_y_mps2;
        const z = handData[i].accel_z_mps2;
        if (x < handYMin) handYMin = x;
        if (y < handYMin) handYMin = y;
        if (z < handYMin) handYMin = z;
        if (x > handYMax) handYMax = x;
        if (y > handYMax) handYMax = y;
        if (z > handYMax) handYMax = z;
    }
    const handYRange = handYMax - handYMin;
    
    const handChartConfig = {
        type: 'line',
        data: {
            datasets: [
                {
                    label: 'Accel X',
                    data: downsampleData(handData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_x_mps2 })),
                    borderColor: '#fa8072',
                    backgroundColor: 'rgba(250, 128, 114, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'Accel Y',
                    data: downsampleData(handData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_y_mps2 })),
                    borderColor: '#00ced1',
                    backgroundColor: 'rgba(0, 206, 209, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'Accel Z',
                    data: downsampleData(handData, 5000).map(d => ({ x: d.timestamp_ms / 1000, y: d.accel_z_mps2 })),
                    borderColor: '#ffa500',
                    backgroundColor: 'rgba(255, 165, 0, 0.1)',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    order: 1
                },
                {
                    label: 'now',
                    data: [
                        { x: 0, y: handYMin - handYRange * 0.1 },
                        { x: 0, y: handYMax + handYRange * 0.1 }
                    ],
                    borderColor: '#000',
                    backgroundColor: 'transparent',
                    borderWidth: 3,
                    pointRadius: 0,
                    tension: 0,
                    order: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            aspectRatio: 3,
            scales: {
                x: {
                    type: 'linear',
                    min: timeAxis.min,
                    max: timeAxis.max,
                    title: {
                        display: true,
                        text: 'Time (s)'
                    }
                },
                y: {
                    title: {
                        display: true,
                        text: 'Acceleration (m/s²)'
                    }
                }
            },
            plugins: {
                legend: {
                    display: true
                },
                annotation: {
                    annotations: {}
                }
            },
            onClick: (event, elements, chart) => {
                if (event && event.native) {
                    event.native.preventDefault();
                    event.native.stopPropagation();
                }
                handleChartClick(event, elements, chart);
            }
        }
    };
    
    handChart = new Chart(handCtx, handChartConfig);
    
    // Kinematic Efficiency Chart - always create (with or without data)
    const kinematicCanvas = document.getElementById('kinematicChart');
    console.log('[DEBUG] Kinematic chart: kinematicEfficiencyData.length=', kinematicEfficiencyData.length, 'canvas exists=', !!kinematicCanvas);
    if (!kinematicCanvas) {
        console.warn('Kinematic efficiency chart canvas not found');
    } else {
        const kinematicCtx = kinematicCanvas.getContext('2d');
        if (!kinematicCtx) {
            console.warn('Could not get 2d context for kinematic chart');
        } else {
            const hasData = kinematicEfficiencyData.length > 0;
            // Sort by time so points display left-to-right; keep one array for tooltip index
            const sortedByTime = hasData
                ? [...kinematicEfficiencyData].sort((a, b) => parseFloat(a.time) - parseFloat(b.time))
                : [];
            const kinematicDataPoints = sortedByTime.map((d) => {
                let color = '#27ae60'; // default green for serve
                if (d.type === 'forehand') color = '#e67e22';
                else if (d.type === 'backhand') color = '#9b59b6';
                return {
                    x: parseFloat(d.time),
                    y: parseFloat(d.kinematic_efficiency_percent),
                    backgroundColor: color,
                    borderColor: color
                };
            });
            const xMax = hasData && kinematicDataPoints.length > 0
                ? Math.max(videoDuration + 2, ...kinematicDataPoints.map(p => p.x))
                : Math.max(videoDuration + 2, 10);
            console.log('[DEBUG] Kinematic chart: hasData=', hasData, 'points=', kinematicDataPoints.length, 'xMax=', xMax);
            const kinematicChartConfig = {
                type: 'line',
                data: {
                    datasets: [{
                        label: 'now',
                        data: [
                            { x: 0, y: 0 },
                            { x: 0, y: 120 }
                        ],
                        borderColor: '#000',
                        backgroundColor: 'transparent',
                        borderWidth: 3,
                        pointRadius: 0,
                        tension: 0,
                        order: 0,
                        segment: {
                            borderColor: () => '#000'
                        }
                    }, {
                        label: hasData ? 'Kinematic Efficiency (%)' : 'Kinematic Efficiency (%) (no data)',
                        data: kinematicDataPoints.map(p => ({ x: p.x, y: p.y })),
                        pointBackgroundColor: kinematicDataPoints.map(p => p.backgroundColor),
                        pointBorderColor: kinematicDataPoints.map(p => p.borderColor),
                        pointRadius: 6,
                        pointHoverRadius: 8,
                        showLine: false,
                        order: 1
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    aspectRatio: 3,
                    scales: {
                        x: {
                            type: 'linear',
                            min: timeAxis.min,
                            max: xMax,
                            title: {
                                display: true,
                                text: 'Time (s)'
                            }
                        },
                        y: {
                            title: {
                                display: true,
                                text: 'Kinematic Efficiency (%)'
                            },
                            min: 0,
                            max: 120
                        }
                    },
                    plugins: {
                        legend: {
                            display: true
                        },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    if (!hasData) return ['No data'];
                                    const index = context.dataIndex;
                                    const d = sortedByTime[index];
                                    if (!d) return [];
                                    return [
                                        `Type: ${d.type}`,
                                        `Efficiency: ${parseFloat(d.kinematic_efficiency_percent).toFixed(1)}%`,
                                        `IPD: ${parseFloat(d.ipd).toFixed(3)}s`,
                                        `TTPV: ${parseFloat(d.ttpv).toFixed(3)}s`
                                    ];
                                }
                            }
                        },
                        annotation: {
                            annotations: {}
                        }
                    },
                    onClick: (event, elements, chart) => {
                        if (event && event.native) {
                            event.native.preventDefault();
                            event.native.stopPropagation();
                        }
                        handleChartClick(event, elements, chart);
                    }
                }
            };
            
            kinematicChart = new Chart(kinematicCtx, kinematicChartConfig);
            console.log('[DEBUG] Kinematic efficiency chart created, datasets=', kinematicChart.data.datasets.length);
        }
    }
    
    const chartStatus = {
        grip: gripChart ? 'OK' : 'FAILED',
        racquet: racquetChart ? 'OK' : 'FAILED',
        hand: handChart ? 'OK' : 'FAILED',
        kinematic: kinematicChart ? 'OK' : 'FAILED'
    };
    console.log('Charts initialized:', chartStatus);
    
    if (gripChart && racquetChart && handChart) {
        let statusMsg = `Charts ready! Grip: ${gripData.length} points, Racquet: ${racquetData.length} points, Hand: ${handData.length} points`;
        if (kinematicChart) {
            statusMsg += `, Kinematic Efficiency: ${kinematicEfficiencyData.length} measurements`;
        }
        updateStatus(statusMsg);
    } else {
        updateStatus('Warning: Some charts failed to initialize', true);
    }
}

// Add stroke markers to charts
function addStrokeMarkers() {
    if (!gripChart || !racquetChart || !handChart) {
        console.warn('Charts not initialized, cannot add stroke markers');
        return;
    }
    
    strokes.forEach((stroke, index) => {
        const baseColor = stroke.type === 'backhand' ? '#9b59b6' : 
                         stroke.type === 'forehand' ? '#e67e22' : '#27ae60';
        const fillColor = stroke.type === 'backhand'
            ? 'rgba(155, 89, 182, 0.10)'
            : stroke.type === 'forehand'
                ? 'rgba(230, 126, 34, 0.10)'
                : 'rgba(39, 174, 96, 0.10)';

        const windowHalfWidth = 0.35; // 0.7s window centred on stroke
        const xStart = stroke.time - windowHalfWidth;
        const xEnd = stroke.time + windowHalfWidth;

        // Vertical dashed line
        const lineId = `stroke_${index}_line`;
        const lineAnnotation = {
            type: 'line',
            scaleID: 'x',
            xMin: stroke.time,
            xMax: stroke.time,
            borderColor: baseColor,
            borderWidth: 2,
            borderDash: [5, 5],
            label: {
                display: true,
                content: stroke.type,
                position: 'start',
                backgroundColor: baseColor,
                color: 'white',
                font: { size: 10 },
                padding: 4
            }
        };

        // Coloured region around the stroke (±0.25s)
        const boxId = `stroke_${index}_box`;
        const boxAnnotation = {
            type: 'box',
            xScaleID: 'x',
            yScaleID: 'y',
            xMin: xStart,
            xMax: xEnd,
            yMin: 'min',
            yMax: 'max',
            backgroundColor: fillColor,
            borderColor: baseColor,
            borderWidth: 0
        };
        
        // Add to all charts (annotations objects keyed by id)
        if (gripChart.options.plugins.annotation) {
            gripChart.options.plugins.annotation.annotations[lineId] = lineAnnotation;
            gripChart.options.plugins.annotation.annotations[boxId] = boxAnnotation;
        }
        if (racquetChart.options.plugins.annotation) {
            racquetChart.options.plugins.annotation.annotations[lineId] = lineAnnotation;
            racquetChart.options.plugins.annotation.annotations[boxId] = boxAnnotation;
        }
        if (handChart.options.plugins.annotation) {
            handChart.options.plugins.annotation.annotations[lineId] = lineAnnotation;
            handChart.options.plugins.annotation.annotations[boxId] = boxAnnotation;
        }
    });

    gripChart.update();
    racquetChart.update();
    handChart.update();
}

// Format seconds as m:ss for zoom segment display
function formatSegmentTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

// Sync zoom video playback rate from Zoom tab UI (so Zoom tab never inherits Full Session speed)
function syncZoomVideoSpeedFromUI() {
    const heatMapVideo = document.getElementById('heatMapVideo');
    const selectEl = document.getElementById('zoomVideoSpeedSelect');
    const inputEl = document.getElementById('zoomVideoSpeedInput');
    if (!heatMapVideo || !inputEl) return;
    const val = selectEl && selectEl.value === 'custom' ? inputEl.value : (selectEl ? selectEl.value : '1');
    const rate = Math.max(0.1, Math.min(4, parseFloat(val) || 1));
    heatMapVideo.playbackRate = rate;
    if (selectEl) syncSpeedSelectFromRate(selectEl, inputEl, rate);
}

// When Zoom tab is shown, sync zoom video speed from its UI so display and actual rate match
function onZoomTabShown() {
    if (document.getElementById('heatmapMiniContent')?.style.display !== 'none') {
        syncZoomVideoSpeedFromUI();
    }
}

// Update zoom video custom controls (time display, seek bar, play/pause icon)
function updateZoomVideoControls() {
    const heatMapVideo = document.getElementById('heatMapVideo');
    const timeEl = document.getElementById('zoomVideoTime');
    const seekEl = document.getElementById('zoomVideoSeek');
    const playBtn = document.getElementById('zoomVideoPlayPause');
    if (!heatMapVideo || !timeEl || !seekEl) return;
    const pos = Math.max(0, heatMapVideo.currentTime - heatMapWindowStart);
    const dur = heatMapWindowDuration;
    timeEl.textContent = `${formatSegmentTime(pos)} / ${formatSegmentTime(dur)}`;
    const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
    seekEl.value = pct;
    if (playBtn) {
        playBtn.textContent = heatMapVideo.paused ? '▶' : '❚❚';
    }
}

// Handle chart click on Zoom tab: seek heatMapVideo to clicked time (within zoom window)
function handleZoomChartClick(event, elements, chart) {
    if (!chart || !chart.scales || !chart.scales.x) return;
    const canvasPosition = Chart.helpers.getRelativePosition(event, chart);
    const clickedValue = chart.scales.x.getValueForPixel(canvasPosition.x);
    const windowEnd = heatMapWindowStart + heatMapWindowDuration;
    const seekTime = Math.max(heatMapWindowStart, Math.min(windowEnd, clickedValue));
    const heatMapVideo = document.getElementById('heatMapVideo');
    if (!heatMapVideo) return;
    try {
        if (heatMapVideo.readyState >= 2 && heatMapVideo.duration > 0) {
            heatMapVideo.currentTime = seekTime;
        }
    } catch (err) {
        console.warn('[handleZoomChartClick] Error seeking:', err);
    }
    updateHeatMapTabPlayhead(seekTime);
    updateZoomVideoControls();
}

// Handle chart click to seek video
function handleChartClick(event, elements, chart) {
    if (!chart || !chart.scales || !chart.scales.x) {
        console.warn('Chart or x scale not available');
        return;
    }
    
    const canvasPosition = Chart.helpers.getRelativePosition(event, chart);
    const xScale = chart.scales.x;
    
    // Get the clicked value from the x-axis
    const clickedValue = xScale.getValueForPixel(canvasPosition.x);
    
    // Clamp to valid video time range
    const seekTime = Math.max(0, Math.min(videoDuration, clickedValue));
    
    const video = document.getElementById('videoPlayer');
    if (!video) {
        console.error('[handleChartClick] Video element not found');
        return;
    }
    
    console.log(`[handleChartClick] Clicked at ${seekTime.toFixed(3)}s (video currently at ${video.currentTime.toFixed(3)}s, readyState: ${video.readyState}, duration: ${video.duration})`);
    console.log(`[handleChartClick] Video properties:`, {
        seekable: video.seekable.length > 0 ? `${video.seekable.start(0)}-${video.seekable.end(0)}` : 'none',
        buffered: video.buffered.length > 0 ? `${video.buffered.start(0)}-${video.buffered.end(0)}` : 'none',
        networkState: video.networkState,
        src: video.currentSrc
    });
    
    // Update visual playhead immediately (this always works)
    updatePlayhead(seekTime);
    console.log(`[handleChartClick] Updated playhead to ${seekTime.toFixed(3)}s`);
    
    // Try a simple seek
    try {
        if (video.readyState >= 2 && video.duration > 0) {
            console.log(`[handleChartClick] Attempting to set video.currentTime from ${video.currentTime.toFixed(3)}s to ${seekTime.toFixed(3)}s`);
            
            // Check if the time is seekable
            if (video.seekable.length > 0) {
                const seekStart = video.seekable.start(0);
                const seekEnd = video.seekable.end(0);
                console.log(`[handleChartClick] Seekable range: ${seekStart.toFixed(3)}s to ${seekEnd.toFixed(3)}s`);
                
                if (seekTime >= seekStart && seekTime <= seekEnd) {
                    video.currentTime = seekTime;
                    console.log(`[handleChartClick] After setting: video.currentTime = ${video.currentTime.toFixed(3)}s`);
                } else {
                    console.error(`[handleChartClick] Seek time ${seekTime.toFixed(3)}s is outside seekable range`);
                }
            } else {
                console.error(`[handleChartClick] Video has no seekable ranges!`);
                video.currentTime = seekTime;
                console.log(`[handleChartClick] Tried anyway: video.currentTime = ${video.currentTime.toFixed(3)}s`);
            }
        } else {
            console.warn(`[handleChartClick] Video not ready: readyState=${video.readyState}, duration=${video.duration}`);
        }
    } catch (err) {
        console.error('[handleChartClick] Error seeking:', err);
    }
}

// Preset playback speeds (YouTube-style)
const SPEED_PRESETS = [0.1, 0.2, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function setVideoSpeed(video, rate) {
    if (!video) return;
    const r = Math.max(0.1, Math.min(4, parseFloat(rate) || 1));
    video.playbackRate = r;
    return r;
}

function syncSpeedSelectFromRate(selectEl, inputEl, rate) {
    if (!selectEl || !inputEl) return;
    const r = parseFloat(rate);
    const preset = SPEED_PRESETS.find(p => Math.abs(p - r) < 0.01);
    if (preset !== undefined) {
        selectEl.value = String(preset);
    } else {
        selectEl.value = 'custom';
    }
    inputEl.value = r.toFixed(1);
}

function setupSpeedControls(video, selectId, inputId, displayId) {
    const selectEl = document.getElementById(selectId);
    const inputEl = document.getElementById(inputId);
    const displayEl = displayId ? document.getElementById(displayId) : null;
    if (!video || !selectEl || !inputEl) return;
    function updateSpeedDisplay() {
        if (displayEl) displayEl.textContent = 'Playback: ' + video.playbackRate + '×';
    }
    if (displayEl) updateSpeedDisplay();
    selectEl.addEventListener('change', () => {
        const val = selectEl.value;
        if (val === 'custom') {
            inputEl.focus();
            return;
        }
        const rate = parseFloat(val) || 1;
        setVideoSpeed(video, rate);
        inputEl.value = rate.toFixed(1);
        updateSpeedDisplay();
    });
    inputEl.addEventListener('change', () => {
        const rate = setVideoSpeed(video, inputEl.value);
        syncSpeedSelectFromRate(selectEl, inputEl, rate);
        updateSpeedDisplay();
    });
    inputEl.addEventListener('input', () => {
        const val = parseFloat(inputEl.value);
        if (!isNaN(val) && val >= 0.1 && val <= 4) {
            setVideoSpeed(video, val);
            syncSpeedSelectFromRate(selectEl, inputEl, val);
            updateSpeedDisplay();
        }
    });
}

// Update chart playhead lines to show current video time
function updateChartCursors(timeMs) {
    const timeSeconds = timeMs / 1000;
    lastPlayheadSeconds = timeSeconds;

    if (pendingPlayheadRAF) return;
    pendingPlayheadRAF = requestAnimationFrame(() => {
        pendingPlayheadRAF = null;
        updatePlayhead(timeSeconds);
    });
}

function updatePlayhead(seconds) {
    // Update grip chart playhead (use main chart's Y-axis mode)
    if (gripChart?.data?.datasets && gripChart.data.datasets.length > 1) {
        const playheadDataset = gripChart.data.datasets.find(d => d.label === 'now');
        if (playheadDataset) {
            const savedMode = gripYAxisMode;
            gripYAxisMode = mainGripYAxisMode;
            let gripYMin = gripData[0]?.grip_force_N ?? 0;
            let gripYMax = gripData[0]?.grip_force_N ?? 0;
            for (let i = 1; i < gripData.length; i++) {
                const force = gripData[i].grip_force_N;
                if (force < gripYMin) gripYMin = force;
                if (force > gripYMax) gripYMax = force;
            }
            const dispMin = getGripY(gripYMin);
            const dispMax = getGripY(gripYMax);
            gripYAxisMode = savedMode;
            const gripYRange = dispMax - dispMin;
            playheadDataset.data = [
                { x: seconds, y: dispMin - gripYRange * 0.1 },
                { x: seconds, y: dispMax + gripYRange * 0.1 }
            ];
            gripChart.update('none');
        }
    }
    
    // Update racquet chart playhead
    if (racquetChart?.data?.datasets && racquetChart.data.datasets.length > 3) {
        const playheadDataset = racquetChart.data.datasets.find(d => d.label === 'now');
        if (playheadDataset) {
            const racquetYMin = Math.min(
                ...racquetData.map(d => d.accel_x_mps2),
                ...racquetData.map(d => d.accel_y_mps2),
                ...racquetData.map(d => d.accel_z_mps2)
            );
            const racquetYMax = Math.max(
                ...racquetData.map(d => d.accel_x_mps2),
                ...racquetData.map(d => d.accel_y_mps2),
                ...racquetData.map(d => d.accel_z_mps2)
            );
            const racquetYRange = racquetYMax - racquetYMin;
            playheadDataset.data = [
                { x: seconds, y: racquetYMin - racquetYRange * 0.1 },
                { x: seconds, y: racquetYMax + racquetYRange * 0.1 }
            ];
            racquetChart.update('none');
        }
    }
    
    // Update hand chart playhead
    if (handChart?.data?.datasets && handChart.data.datasets.length > 3) {
        const playheadDataset = handChart.data.datasets.find(d => d.label === 'now');
        if (playheadDataset) {
            // Use loop to avoid stack overflow
            let handYMin = handData[0]?.accel_x_mps2 ?? 0;
            let handYMax = handData[0]?.accel_x_mps2 ?? 0;
            for (let i = 0; i < handData.length; i++) {
                const x = handData[i].accel_x_mps2;
                const y = handData[i].accel_y_mps2;
                const z = handData[i].accel_z_mps2;
                if (x < handYMin) handYMin = x;
                if (y < handYMin) handYMin = y;
                if (z < handYMin) handYMin = z;
                if (x > handYMax) handYMax = x;
                if (y > handYMax) handYMax = y;
                if (z > handYMax) handYMax = z;
            }
            const handYRange = handYMax - handYMin;
            playheadDataset.data = [
                { x: seconds, y: handYMin - handYRange * 0.1 },
                { x: seconds, y: handYMax + handYRange * 0.1 }
            ];
            handChart.update('none');
        }
    }
    
    // Update kinematic efficiency chart playhead (full y range 0–120)
    if (kinematicChart?.data?.datasets && kinematicChart.data.datasets.length > 1) {
        const playheadDataset = kinematicChart.data.datasets.find(d => d.label === 'now');
        if (playheadDataset) {
            playheadDataset.data = [
                { x: seconds, y: 0 },
                { x: seconds, y: 120 }
            ];
            kinematicChart.update('none');
        }
    }
}

// Display pain notes as chips
function displayPainNotes() {
    const painList = document.getElementById('painList');
    if (!painList) return;
    
    painList.innerHTML = '';
    
    painData.forEach((pain, index) => {
        const chip = document.createElement('div');
        chip.className = 'pain-chip';
        chip.innerHTML = `
            <span class="pain-time">${(pain.timestamp_ms / 1000).toFixed(2)}s</span>
            <span class="pain-level">Level ${pain.pain_level}</span>
        `;
        
        // Click to seek video
        chip.addEventListener('click', () => {
            const video = document.getElementById('videoPlayer');
            if (video) {
                video.currentTime = pain.timestamp_ms / 1000;
            }
        });
        
        painList.appendChild(chip);
    });
}

// Display calibration (max grip strength pre/post: 3 trials + average)
function displayCalibration() {
    const section = document.getElementById('calibrationSection');
    const preEl = document.getElementById('calibrationPre');
    const postEl = document.getElementById('calibrationPost');
    if (!section || !preEl || !postEl) return;

    if (!calibrationData || calibrationData.length === 0) {
        section.style.display = 'none';
        return;
    }

    const preTrials = calibrationData.filter(r => String(r.phase).toLowerCase() === 'pre');
    const postTrials = calibrationData.filter(r => String(r.phase).toLowerCase() === 'post');
    const preAvg = preTrials.length ? preTrials.reduce((s, r) => s + parseFloat(r.sum), 0) / preTrials.length : 0;
    const postAvg = postTrials.length ? postTrials.reduce((s, r) => s + parseFloat(r.sum), 0) / postTrials.length : 0;

    const fmt = (n) => (typeof n === 'number' && !isNaN(n) ? n.toFixed(1) : '—');
    preEl.innerHTML = preTrials.length
        ? preTrials.map((t, i) => `Trial ${i + 1}: ${fmt(parseFloat(t.sum))} N`).join('<br>') + `<br><strong>Average: ${fmt(preAvg)} N</strong>`
        : 'No data';
    postEl.innerHTML = postTrials.length
        ? postTrials.map((t, i) => `Trial ${i + 1}: ${fmt(parseFloat(t.sum))} N`).join('<br>') + `<br><strong>Average: ${fmt(postAvg)} N</strong>`
        : 'No data';

    section.style.display = 'block';
}

// Add pain markers to charts
function addPainMarkers() {
    if (!gripChart || !racquetChart || !handChart) return;
    
    // Remove old pain markers
    [gripChart, racquetChart, handChart].forEach(chart => {
        if (chart.options.plugins.annotation) {
            Object.keys(chart.options.plugins.annotation.annotations).forEach(key => {
                if (key.startsWith('pain_')) {
                    delete chart.options.plugins.annotation.annotations[key];
                }
            });
        }
    });
    
    // Add pain markers
    painData.forEach((pain, index) => {
        const painTime = pain.timestamp_ms / 1000;
        const painLevel = pain.pain_level;
        
        // Color based on pain level (green to red)
        const intensity = painLevel / 10;
        const color = `rgba(${255 * intensity}, ${255 * (1 - intensity)}, 0, 0.6)`;
        
        const lineId = `pain_${index}_line`;
        const pointId = `pain_${index}_point`;
        
        const lineAnnotation = {
            type: 'line',
            scaleID: 'x',
            xMin: painTime,
            xMax: painTime,
            borderColor: color,
            borderWidth: 3,
            borderDash: [10, 5],
            label: {
                display: true,
                content: `Pain: ${painLevel}`,
                position: 'start',
                backgroundColor: color,
                color: 'white',
                font: { size: 10 }
            }
        };
        
        const pointAnnotation = {
            type: 'point',
            xValue: painTime,
            yValue: 'max',
            backgroundColor: color,
            radius: 8,
            borderColor: 'white',
            borderWidth: 2
        };
        
        [gripChart, racquetChart, handChart].forEach(chart => {
            if (chart.options.plugins.annotation) {
                chart.options.plugins.annotation.annotations[lineId] = lineAnnotation;
                chart.options.plugins.annotation.annotations[pointId] = pointAnnotation;
            }
        });
    });
    
    gripChart.update();
    racquetChart.update();
    handChart.update();
}


// Initialize the color scale gradient (optionally with min/max for labels)
function initializeHeatmapScale(minVal, maxVal) {
    const scaleGradient = document.getElementById('scaleGradient');
    const scaleMin = document.getElementById('scaleMin');
    const scaleMax = document.getElementById('scaleMax');
    
    if (!scaleGradient || !scaleMin || !scaleMax) return;
    
    // Create gradient from yellow to red
    const gradientSteps = 100;
    let gradientHTML = '';
    
    for (let i = 0; i < gradientSteps; i++) {
        const normalized = i / (gradientSteps - 1);
        // Yellow (255, 255, 0) to Red (255, 0, 0) transition
        const red = 255;
        const green = Math.floor(255 * (1 - normalized)); // Start at 255 (yellow), go to 0 (red)
        const blue = 0;
        const color = `rgb(${red}, ${green}, ${blue})`;
        const height = 100 / gradientSteps;
        gradientHTML += `<div style="height: ${height}%; background-color: ${color};"></div>`;
    }
    
    scaleGradient.innerHTML = gradientHTML;
    
    // Update scale labels - max at bottom (red), min at top (yellow)
    const minV = minVal != null ? minVal : globalHeatmapMin;
    const maxV = maxVal != null ? maxVal : globalHeatmapMax;
    if (maxV > minV) {
        scaleMax.textContent = minV.toFixed(1);
        scaleMin.textContent = maxV.toFixed(1);
    }
}

// Render heatmap from a 4x10 grid of average forces and optional min/max for scale
function renderHeatmapFromAverages(grid4x10, minVal, maxVal) {
    globalHeatmapMin = minVal;
    globalHeatmapMax = maxVal;
    const range = globalHeatmapMax - globalHeatmapMin || 1;
    const heatmapGrid = document.getElementById('heatmapGrid');
    if (!heatmapGrid) return;
    heatmapGrid.innerHTML = '';
    for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 10; col++) {
            const force = grid4x10[row][col];
            const normalized = range > 0 ? (force - globalHeatmapMin) / range : 0;
            const clamped = Math.max(0, Math.min(1, normalized));
            const red = 255;
            const green = Math.floor(255 * (1 - clamped));
            const blue = 0;
            const bgColor = `rgb(${red}, ${green}, ${blue})`;
            const cell = document.createElement('div');
            cell.style.cssText = `
                aspect-ratio: 1;
                min-width: 0;
                background-color: ${bgColor};
                border: 1px solid #333;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 13pt;
                font-family: monospace;
                color: ${clamped > 0.6 ? 'white' : 'black'};
                font-weight: bold;
                cursor: pointer;
                box-sizing: border-box;
            `;
            cell.textContent = force > 0 ? force.toFixed(1) : '';
            cell.title = `Row ${row}, Col ${col}: ${force > 0 ? force.toFixed(2) : '0.00'}N`;
            heatmapGrid.appendChild(cell);
        }
    }
    initializeHeatmapScale(globalHeatmapMin, globalHeatmapMax);
}

// Update raw heat map at a given absolute time (from heatmapWindowGridData)
function updateHeatmapRaw(timeSeconds) {
    const timeMs = timeSeconds * 1000;
    const gridAtTime = heatmapWindowGridData.filter(d => Math.abs(d.timestamp_ms - timeMs) < 2.5);
    const heatmapTimeEl = document.getElementById('heatmapTime');
    if (heatmapTimeEl) heatmapTimeEl.textContent = timeSeconds.toFixed(2);
    if (gridAtTime.length === 0) {
        clearHeatmap();
        return;
    }
    const grid = Array(4).fill(null).map(() => Array(10).fill(0));
    const counts = Array(4).fill(null).map(() => Array(10).fill(0));
    gridAtTime.forEach(d => {
        const r = parseInt(d.row, 10);
        const c = parseInt(d.column, 10);
        if (r >= 0 && r < 4 && c >= 0 && c < 10) {
            grid[r][c] += d.grip_force_N;
            counts[r][c] += 1;
        }
    });
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 10; c++) {
            if (counts[r][c] > 0) grid[r][c] /= counts[r][c];
        }
    }
    renderHeatmapFromAverages(grid, globalHeatmapMin, globalHeatmapMax);
}

// Update heat map tab mini charts' now line and raw heat map when video time changes
function updateHeatMapTabPlayhead(timeSeconds) {
    if (heatMapGripChart && heatMapGripChart.data.datasets.length > 1) {
        const playhead = heatMapGripChart.data.datasets.find(d => d.label === 'now');
        if (playhead && playhead.data && playhead.data.length >= 2) {
            const pad = (heatMapGripYMax - heatMapGripYMin) * 0.1 || 10;
            playhead.data[0] = { x: timeSeconds, y: heatMapGripYMin - pad };
            playhead.data[1] = { x: timeSeconds, y: heatMapGripYMax + pad };
            heatMapGripChart.update('none');
        }
    }
    if (heatMapKinematicChart?.data?.datasets && heatMapKinematicChart.data.datasets.length > 1) {
        const playhead = heatMapKinematicChart.data.datasets.find(d => d.label === 'now');
        if (playhead) {
            playhead.data[0] = { x: timeSeconds, y: 0 };
            playhead.data[1] = { x: timeSeconds, y: 120 };
            heatMapKinematicChart.update('none');
        }
    }
    updateHeatmapRaw(timeSeconds);
}

// Load heat map tab: mini main view for custom window (video, grip, raw heat map, efficiency)
async function loadHeatmapForWindow(startSec, durationSec) {
    const statusEl = document.getElementById('heatmapStatus');
    const placeholder = document.getElementById('heatmapPlaceholder');
    const miniContent = document.getElementById('heatmapMiniContent');
    if (statusEl) statusEl.textContent = 'Loading...';
    const dataPath = sessionBasePath ? `${sessionBasePath}/` : '';
    try {
        const response = await fetch(`${dataPath}grip_force_grid_data.csv`);
        if (!response.ok) throw new Error('Failed to load grip_force_grid_data.csv');
        const text = await response.text();
        const gridData = parseCSV(text, ['timestamp_ms', 'row', 'column', 'grip_force_N']);
        const startMs = startSec * 1000;
        const endMs = (startSec + durationSec) * 1000;
        heatmapWindowGridData = gridData.filter(d => d.timestamp_ms >= startMs && d.timestamp_ms < endMs);
        if (heatmapWindowGridData.length === 0) {
            if (statusEl) statusEl.textContent = '';
            throw new Error(`No grid data in window ${startSec}s–${(startSec + durationSec).toFixed(1)}s`);
        }
        heatMapWindowStart = startSec;
        heatMapWindowDuration = durationSec;
        globalHeatmapMin = heatmapWindowGridData[0].grip_force_N;
        globalHeatmapMax = heatmapWindowGridData[0].grip_force_N;
        for (let i = 1; i < heatmapWindowGridData.length; i++) {
            const f = heatmapWindowGridData[i].grip_force_N;
            if (f < globalHeatmapMin) globalHeatmapMin = f;
            if (f > globalHeatmapMax) globalHeatmapMax = f;
        }
        const videoSource = document.getElementById('videoSource');
        const heatMapVideo = document.getElementById('heatMapVideo');
        const segmentLabel = document.getElementById('zoomVideoSegmentLabel');
        const loopCheckbox = document.getElementById('zoomVideoLoop');
        if (segmentLabel) {
            segmentLabel.textContent = `Segment: ${startSec.toFixed(1)}s – ${(startSec + durationSec).toFixed(1)}s (${durationSec.toFixed(1)}s)`;
        }
        if (heatMapVideo && videoSource && videoSource.src) {
            heatMapVideo.src = videoSource.src;
            heatMapVideo.currentTime = startSec;
            heatMapVideo.removeAttribute('controls');
            heatMapVideo.load();
            const windowEnd = heatMapWindowStart + heatMapWindowDuration;
            // Always start zoom segment at 1× and sync UI; set again after load in case load() resets rate
            const applyZoomSpeedOne = () => {
                heatMapVideo.playbackRate = 1;
                const zoomSpeedSelect = document.getElementById('zoomVideoSpeedSelect');
                const zoomSpeedInput = document.getElementById('zoomVideoSpeedInput');
                if (zoomSpeedSelect) zoomSpeedSelect.value = '1';
                if (zoomSpeedInput) zoomSpeedInput.value = '1';
            };
            applyZoomSpeedOne();
            heatMapVideo.onloadeddata = () => {
                applyZoomSpeedOne();
                updateZoomVideoControls();
            };
            heatMapVideo.ontimeupdate = () => {
                let t = heatMapVideo.currentTime;
                if (t < heatMapWindowStart) {
                    heatMapVideo.currentTime = heatMapWindowStart;
                    t = heatMapWindowStart;
                } else if (t >= windowEnd) {
                    if (loopCheckbox && loopCheckbox.checked) {
                        heatMapVideo.currentTime = heatMapWindowStart;
                        t = heatMapWindowStart;
                    } else {
                        heatMapVideo.pause();
                        heatMapVideo.currentTime = windowEnd;
                        t = windowEnd;
                    }
                }
                updateHeatMapTabPlayhead(t);
                updateZoomVideoControls();
            };
            heatMapVideo.onloadedmetadata = () => {
                heatMapVideo.currentTime = startSec;
                updateZoomVideoControls();
            };
            heatMapVideo.onseeked = () => {
                let t = heatMapVideo.currentTime;
                if (t < heatMapWindowStart) {
                    heatMapVideo.currentTime = heatMapWindowStart;
                } else if (t > windowEnd) {
                    heatMapVideo.currentTime = loopCheckbox && loopCheckbox.checked ? heatMapWindowStart : windowEnd;
                }
                updateHeatMapTabPlayhead(heatMapVideo.currentTime);
                updateZoomVideoControls();
            };
            const isAtSegmentEnd = () => heatMapVideo.currentTime >= windowEnd - 0.05;
            const playOrRestart = () => {
                if (heatMapVideo.paused) {
                    if (isAtSegmentEnd()) heatMapVideo.currentTime = heatMapWindowStart;
                    heatMapVideo.play();
                } else {
                    heatMapVideo.pause();
                }
            };
            heatMapVideo.onclick = playOrRestart;
            const playBtn = document.getElementById('zoomVideoPlayPause');
            const seekEl = document.getElementById('zoomVideoSeek');
            if (playBtn) {
                playBtn.onclick = playOrRestart;
            }
            if (seekEl) {
                seekEl.min = 0;
                seekEl.max = 100;
                seekEl.value = 0;
                seekEl.oninput = () => {
                    const pct = parseFloat(seekEl.value);
                    const segTime = (pct / 100) * heatMapWindowDuration;
                    heatMapVideo.currentTime = heatMapWindowStart + segTime;
                };
            }
            setupSpeedControls(heatMapVideo, 'zoomVideoSpeedSelect', 'zoomVideoSpeedInput');
            updateZoomVideoControls();
        }
        const gripFiltered = gripData.filter(d => {
            const t = d.timestamp_ms / 1000;
            return t >= startSec && t <= startSec + durationSec;
        });
        const effFiltered = kinematicEfficiencyData.filter(d => {
            const t = parseFloat(d.time);
            return t >= startSec && t <= startSec + durationSec;
        });
        if (heatMapGripChart) {
            heatMapGripChart.destroy();
            heatMapGripChart = null;
        }
        if (heatMapKinematicChart) {
            heatMapKinematicChart.destroy();
            heatMapKinematicChart = null;
        }
        gripYAxisMode = zoomGripYAxisMode;
        const gripYMinRaw = gripFiltered.length ? Math.min(...gripFiltered.map(d => d.grip_force_N)) : 0;
        const gripYMaxRaw = gripFiltered.length ? Math.max(...gripFiltered.map(d => d.grip_force_N)) : 300;
        heatMapGripYMin = gripYMinRaw;
        heatMapGripYMax = gripYMaxRaw;
        const gripYMin = getGripY(gripYMinRaw);
        const gripYMax = getGripY(gripYMaxRaw);
        const gripYRange = gripYMax - gripYMin || 1;
        const gripCtx = document.getElementById('heatMapGripChart').getContext('2d');
        heatMapGripChart = new Chart(gripCtx, {
            type: 'line',
            data: {
                datasets: [{
                    label: 'now',
                    data: [
                        { x: startSec, y: gripYMin - gripYRange * 0.1 },
                        { x: startSec, y: gripYMax + gripYRange * 0.1 }
                    ],
                    borderColor: '#000',
                    backgroundColor: 'transparent',
                    borderWidth: 3,
                    pointRadius: 0,
                    tension: 0,
                    order: 0
                }, {
                    label: getGripYAxisLabel(),
                    data: gripFiltered.map(d => ({ x: d.timestamp_ms / 1000, y: getGripY(d.grip_force_N) })),
                    borderColor: '#3498db',
                    backgroundColor: 'rgba(52, 152, 219, 0.1)',
                    borderWidth: 2,
                    pointRadius: 0,
                    tension: 0.25,
                    order: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: { type: 'linear', min: startSec, max: startSec + durationSec, title: { display: true, text: 'Time (s)' } },
                    y: { title: { display: true, text: getGripYAxisLabel() } }
                },
                plugins: { legend: { display: true } },
                onClick: (event, elements, chart) => {
                    if (event?.native) {
                        event.native.preventDefault();
                        event.native.stopPropagation();
                    }
                    handleZoomChartClick(event, elements, chart);
                }
            }
        });
        const effSorted = [...effFiltered].sort((a, b) => parseFloat(a.time) - parseFloat(b.time));
        const kinematicDataPoints = effSorted.map(d => {
            let color = '#27ae60';
            if (d.type === 'forehand') color = '#e67e22';
            else if (d.type === 'backhand') color = '#9b59b6';
            return { x: parseFloat(d.time), y: parseFloat(d.kinematic_efficiency_percent), backgroundColor: color, borderColor: color };
        });
        const kinCtx = document.getElementById('heatMapKinematicChart').getContext('2d');
        heatMapKinematicChart = new Chart(kinCtx, {
            type: 'line',
            data: {
                datasets: [{
                    label: 'now',
                    data: [{ x: startSec, y: 0 }, { x: startSec, y: 120 }],
                    borderColor: '#000',
                    backgroundColor: 'transparent',
                    borderWidth: 3,
                    pointRadius: 0,
                    tension: 0,
                    order: 0
                }, {
                    label: 'Kinematic Efficiency (%)',
                    data: kinematicDataPoints.map(p => ({ x: p.x, y: p.y })),
                    pointBackgroundColor: kinematicDataPoints.map(p => p.backgroundColor),
                    pointBorderColor: kinematicDataPoints.map(p => p.borderColor),
                    pointRadius: 4,
                    showLine: false,
                    order: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: { type: 'linear', min: startSec, max: startSec + durationSec, title: { display: true, text: 'Time (s)' } },
                    y: { min: 0, max: 120, title: { display: true, text: 'Efficiency (%)' } }
                },
                plugins: { legend: { display: true } },
                onClick: (event, elements, chart) => {
                    if (event?.native) {
                        event.native.preventDefault();
                        event.native.stopPropagation();
                    }
                    handleZoomChartClick(event, elements, chart);
                }
            }
        });
        if (placeholder) placeholder.style.display = 'none';
        if (miniContent) miniContent.style.display = 'block';
        initializeHeatmapScale(globalHeatmapMin, globalHeatmapMax);
        updateHeatmapRaw(startSec);
        if (heatMapVideo) {
            heatMapVideo.currentTime = startSec;
            updateHeatMapTabPlayhead(startSec);
        }
        if (statusEl) statusEl.textContent = 'Loaded.';
    } catch (err) {
        console.error('Error loading heat map window:', err);
        if (statusEl) statusEl.textContent = 'Error: ' + err.message;
        if (placeholder) placeholder.style.display = 'block';
        if (miniContent) miniContent.style.display = 'none';
        clearHeatmap();
    }
}

// Clear heatmap
function clearHeatmap() {
    const heatmapGrid = document.getElementById('heatmapGrid');
    if (heatmapGrid) {
        heatmapGrid.innerHTML = '';
        // Fill with empty cells
        for (let i = 0; i < 40; i++) {
            const cell = document.createElement('div');
            cell.style.cssText = `
                aspect-ratio: 1;
                background-color: #ddd;
                border: 1px solid #999;
            `;
            heatmapGrid.appendChild(cell);
        }
    }
}

// Setup tab switching
function setupTabs() {
    const videoTab = document.getElementById('videoTab');
    const summaryTab = document.getElementById('summaryTab');
    const heatMapTab = document.getElementById('heatMapTab');
    const allSessionsBtn = document.getElementById('allSessionsBtn');
    const videoView = document.getElementById('videoView');
    const summaryView = document.getElementById('summaryView');
    const heatMapView = document.getElementById('heatMapView');
    const allSessionsView = document.getElementById('allSessionsView');
    
    if (!videoTab || !summaryTab || !videoView || !summaryView) {
        console.warn('Tab elements not found');
        return;
    }
    
    const setActiveTab = (activeTab, activeView) => {
        // Hide all views
        videoView.style.display = 'none';
        summaryView.style.display = 'none';
        if (heatMapView) heatMapView.style.display = 'none';
        if (allSessionsView) allSessionsView.style.display = 'none';
        
        // Reset all tab styles
        videoTab.style.background = '#f0e8ff';
        videoTab.style.color = '#7d5ba3';
        videoTab.style.fontWeight = '600';
        videoTab.style.boxShadow = 'none';
        summaryTab.style.background = '#f0e8ff';
        summaryTab.style.color = '#7d5ba3';
        summaryTab.style.fontWeight = '600';
        summaryTab.style.boxShadow = 'none';
        if (heatMapTab) {
            heatMapTab.style.background = '#f0e8ff';
            heatMapTab.style.color = '#7d5ba3';
            heatMapTab.style.fontWeight = '600';
            heatMapTab.style.boxShadow = 'none';
        }
        
        // Set active tab and view
        activeTab.style.background = 'linear-gradient(135deg, #9b7dd4 0%, #8b6fc7 100%)';
        activeTab.style.color = 'white';
        activeTab.style.fontWeight = '600';
        activeTab.style.boxShadow = '0 -2px 8px rgba(155, 125, 212, 0.2)';
        activeView.style.display = 'block';
    };
    
    videoTab.addEventListener('click', () => setActiveTab(videoTab, videoView));
    summaryTab.addEventListener('click', () => setActiveTab(summaryTab, summaryView));
    if (heatMapTab && heatMapView) {
        heatMapTab.addEventListener('click', () => {
            setActiveTab(heatMapTab, heatMapView);
            onZoomTabShown();
        });
    }
    
    // Heat map Load button: load grid for selected time window
    const heatmapLoadBtn = document.getElementById('heatmapLoadBtn');
    if (heatmapLoadBtn) {
        heatmapLoadBtn.addEventListener('click', () => {
            const start = parseFloat(document.getElementById('heatmapStart')?.value || 0);
            const duration = parseFloat(document.getElementById('heatmapDuration')?.value || 5);
            if (duration <= 0) return;
            loadHeatmapForWindow(start, duration);
        });
    }
    
    // Handle all sessions button
    if (allSessionsBtn && allSessionsView) {
        allSessionsBtn.addEventListener('click', () => {
            // Hide session views
            videoView.style.display = 'none';
            summaryView.style.display = 'none';
            if (heatMapView) heatMapView.style.display = 'none';
            allSessionsView.style.display = 'block';
            
            // Reset tab styles
            videoTab.style.background = '#f0e8ff';
            videoTab.style.color = '#7d5ba3';
            videoTab.style.fontWeight = '600';
            videoTab.style.boxShadow = 'none';
            summaryTab.style.background = '#f0e8ff';
            summaryTab.style.color = '#7d5ba3';
            summaryTab.style.fontWeight = '600';
            summaryTab.style.boxShadow = 'none';
            if (heatMapTab) {
                heatMapTab.style.background = '#f0e8ff';
                heatMapTab.style.color = '#7d5ba3';
                heatMapTab.style.fontWeight = '600';
                heatMapTab.style.boxShadow = 'none';
            }
            
            // Load all sessions data (with small delay to ensure view is visible)
            setTimeout(() => {
                loadAllSessionsSummary();
            }, 100);
        });
    }
}

// Store summary chart instances for cleanup
let summaryCharts = [];

// Calculate and display session summary
function calculateAndDisplaySummary() {
    // Destroy existing summary charts
    summaryCharts.forEach(chart => {
        if (chart && typeof chart.destroy === 'function') {
            try {
                chart.destroy();
            } catch (e) {
                console.warn('Error destroying chart:', e);
            }
        }
    });
    summaryCharts = [];
    
    if (strokes.length === 0) {
        console.warn('No stroke data available for summary');
        return;
    }
    
    // 1. Stroke Type Distribution
    const strokeCounts = { forehand: 0, backhand: 0, serve: 0 };
    strokes.forEach(s => {
        if (strokeCounts[s.type] !== undefined) {
            strokeCounts[s.type]++;
        }
    });
    
    const totalStrokes = strokes.length;
    const forehandPct = ((strokeCounts.forehand / totalStrokes) * 100).toFixed(1);
    const backhandPct = ((strokeCounts.backhand / totalStrokes) * 100).toFixed(1);
    const servePct = ((strokeCounts.serve / totalStrokes) * 100).toFixed(1);
    
    // Create circular (pie/donut) chart for stroke distribution
    const strokeChartCanvas = document.getElementById('strokeDistributionChart');
    const strokeLegendDiv = document.getElementById('strokeDistributionLegend');
    
    if (strokeChartCanvas && strokeLegendDiv) {
        const ctx = strokeChartCanvas.getContext('2d');
        
        // Create pie chart
        const strokeChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Forehand', 'Backhand', 'Serve'],
                datasets: [{
                    data: [strokeCounts.forehand, strokeCounts.backhand, strokeCounts.serve],
                    backgroundColor: ['#e67e22', '#9b59b6', '#27ae60'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: {
                        display: false
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                const label = context.label || '';
                                const value = context.parsed || 0;
                                const percentage = ((value / totalStrokes) * 100).toFixed(1);
                                return `${label}: ${value} strokes (${percentage}%)`;
                            }
                        }
                    }
                }
            }
        });
        summaryCharts.push(strokeChart);
        
        // Create legend
        strokeLegendDiv.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 15px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 20px; height: 20px; background: #e67e22; border-radius: 50%;"></div>
                    <div style="flex: 1;">
                        <span style="color: #666; font-size: 0.9em;">Forehand</span>
                        <span style="font-weight: bold; font-size: 1.2em; margin-left: 10px;">${forehandPct}%</span>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 20px; height: 20px; background: #9b59b6; border-radius: 50%;"></div>
                    <div style="flex: 1;">
                        <span style="color: #666; font-size: 0.9em;">Backhand</span>
                        <span style="font-weight: bold; font-size: 1.2em; margin-left: 10px;">${backhandPct}%</span>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 20px; height: 20px; background: #27ae60; border-radius: 50%;"></div>
                    <div style="flex: 1;">
                        <span style="color: #666; font-size: 0.9em;">Serve</span>
                        <span style="font-weight: bold; font-size: 1.2em; margin-left: 10px;">${servePct}%</span>
                    </div>
                </div>
            </div>
        `;
    }
    
    // 2. Grip Force by Stroke Type
    gripYAxisMode = summaryGripByTypeYAxisMode;
    const gripByType = { forehand: [], backhand: [], serve: [] };
    
    strokes.forEach(stroke => {
        // Find grip force at stroke time (±50ms window)
        const strokeTimeMs = stroke.time * 1000;
        const window = 50; // 50ms window
        
        const gripAtStroke = gripData.filter(g => 
            Math.abs(g.timestamp_ms - strokeTimeMs) < window
        );
        
        if (gripAtStroke.length > 0) {
            const avgGrip = gripAtStroke.reduce((sum, g) => sum + g.grip_force_N, 0) / gripAtStroke.length;
            if (gripByType[stroke.type]) {
                gripByType[stroke.type].push(avgGrip);
            }
        }
    });
    
    const gripStats = {};
    ['forehand', 'backhand', 'serve'].forEach(type => {
        const grips = gripByType[type];
        if (grips.length > 0) {
            gripStats[type] = {
                mean: grips.reduce((a, b) => a + b, 0) / grips.length,
                min: Math.min(...grips),
                max: Math.max(...grips),
                count: grips.length
            };
        }
    });
    
    const gripByTypeDiv = document.getElementById('gripByStrokeType');
    if (gripByTypeDiv) {
        let html = '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 15px;">';
        
        ['forehand', 'backhand', 'serve'].forEach(type => {
            const stats = gripStats[type];
            if (stats) {
                const color = type === 'forehand' ? '#e67e22' : type === 'backhand' ? '#9b59b6' : '#27ae60';
                const unit = gripYAxisMode === 'percent' ? '%' : 'N';
                const dispMean = getGripY(stats.mean);
                html += `
                    <div style="padding: 15px; background: white; border-radius: 6px; border-left: 4px solid ${color};">
                        <h4 style="margin: 0 0 10px 0; color: ${color}; text-transform: capitalize;">${type}</h4>
                        <div style="font-size: 1.2em; font-weight: bold; margin-bottom: 5px;">${dispMean.toFixed(1)} ${unit}</div>
                        <div style="font-size: 0.9em; color: #666;">Average Grip Force</div>
                        <div style="margin-top: 10px; font-size: 0.85em; color: #888;">
                            Range: ${getGripY(stats.min).toFixed(1)} - ${getGripY(stats.max).toFixed(1)} ${unit}<br>
                            (${stats.count} strokes)
                        </div>
                    </div>
                `;
            }
        });
        
        html += '</div>';
        gripByTypeDiv.innerHTML = html;
    }
    
    // 3. Efficiency Trends Throughout Session
    if (kinematicEfficiencyData.length > 0) {
        const efficiencyByType = { forehand: [], backhand: [], serve: [] };
        
        kinematicEfficiencyData.forEach(d => {
            const type = d.type;
            if (efficiencyByType[type]) {
                efficiencyByType[type].push({
                    time: parseFloat(d.time),
                    efficiency: parseFloat(d.kinematic_efficiency_percent)
                });
            }
        });
        
        const efficiencyTrendsDiv = document.getElementById('efficiencyTrends');
        if (efficiencyTrendsDiv) {
            let html = '';
            
            ['forehand', 'backhand', 'serve'].forEach(type => {
                const efficiencies = efficiencyByType[type];
                if (efficiencies.length > 0) {
                    // Sort by time
                    efficiencies.sort((a, b) => a.time - b.time);
                    
                    const color = type === 'forehand' ? '#e67e22' : type === 'backhand' ? '#9b59b6' : '#27ae60';
                    const chartId = `efficiencyChart_${type}`;
                    
                    // Calculate first half and second half averages
                    const firstHalf = efficiencies.slice(0, Math.ceil(efficiencies.length / 2));
                    const secondHalf = efficiencies.slice(Math.ceil(efficiencies.length / 2));
                    const firstAvg = firstHalf.length > 0 ? firstHalf.reduce((sum, e) => sum + e.efficiency, 0) / firstHalf.length : 0;
                    const secondAvg = secondHalf.length > 0 ? secondHalf.reduce((sum, e) => sum + e.efficiency, 0) / secondHalf.length : 0;
                    
                    html += `
                        <div style="padding: 20px; background: white; border-radius: 6px; border-left: 4px solid ${color}; margin-bottom: 20px;">
                            <h4 style="margin: 0 0 15px 0; color: ${color}; text-transform: capitalize;">${type}</h4>
                            <div style="margin-bottom: 20px; height: 200px;">
                                <canvas id="${chartId}"></canvas>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-top: 15px;">
                                <div>
                                    <div style="font-size: 0.9em; color: #666;">First Half Average</div>
                                    <div style="font-size: 1.3em; font-weight: bold;">${firstAvg.toFixed(1)}%</div>
                                </div>
                                <div>
                                    <div style="font-size: 0.9em; color: #666;">Second Half Average</div>
                                    <div style="font-size: 1.3em; font-weight: bold;">${secondAvg.toFixed(1)}%</div>
                                </div>
                            </div>
                        </div>
                    `;
                }
            });
            
            if (html === '') {
                html = '<p style="color: #666;">No efficiency data available</p>';
            }
            
            efficiencyTrendsDiv.innerHTML = html;
            
            // Create time series charts for each stroke type
            setTimeout(() => {
                ['forehand', 'backhand', 'serve'].forEach(type => {
                    const efficiencies = efficiencyByType[type];
                    if (efficiencies.length > 0) {
                        const chartId = `efficiencyChart_${type}`;
                        const canvas = document.getElementById(chartId);
                        if (canvas) {
                            const ctx = canvas.getContext('2d');
                            const color = type === 'forehand' ? '#e67e22' : type === 'backhand' ? '#9b59b6' : '#27ae60';
                            
                            const chart = new Chart(ctx, {
                                type: 'scatter',
                                data: {
                                    datasets: [{
                                        label: `${type.charAt(0).toUpperCase() + type.slice(1)} Efficiency (%)`,
                                        data: efficiencies.map(e => ({ x: e.time, y: e.efficiency })),
                                        borderColor: color,
                                        backgroundColor: color,
                                        pointRadius: 6,
                                        pointHoverRadius: 8,
                                        showLine: false
                                    }]
                                },
                                options: {
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    scales: {
                                        x: {
                                            type: 'linear',
                                            title: {
                                                display: true,
                                                text: 'Time (s)'
                                            },
                                            min: getTimeAxisRange().min,
                                            max: getTimeAxisRange().max
                                        },
                                        y: {
                                            title: {
                                                display: true,
                                                text: 'Efficiency (%)'
                                            },
                                            min: 0,
                                            max: 120
                                        }
                                    },
                                    plugins: {
                                        legend: {
                                            display: true
                                        }
                                    }
                                }
                            });
                        }
                    }
                });
            }, 100);
            
            // Add grip force trends by stroke type (show only peaks around stroke instances)
            gripYAxisMode = summaryGripTrendsYAxisMode;
            const gripForceTrendsDiv = document.getElementById('gripForceTrends');
            if (gripForceTrendsDiv) {
                let gripHtml = '';
                
                ['forehand', 'backhand', 'serve'].forEach(type => {
                    // Get all strokes of this type
                    const strokeTimes = strokes.filter(s => s.type === type).map(s => s.time);
                    if (strokeTimes.length === 0) return;
                    
                    // Get grip force data only around stroke instances (±700ms window)
                    const gripForcesForType = [];
                    const strokeWindow = 0.7; // 700ms window around each stroke
                    
                    strokeTimes.forEach(strokeTime => {
                        const strokeTimeMs = strokeTime * 1000;
                        const windowStart = strokeTime - strokeWindow;
                        const windowEnd = strokeTime + strokeWindow;
                        
                        const gripAroundStroke = gripData.filter(g => {
                            const timeSec = g.timestamp_ms / 1000;
                            return timeSec >= windowStart && timeSec <= windowEnd;
                        }).map(g => ({
                            x: g.timestamp_ms / 1000,
                            y: g.grip_force_N
                        }));
                        
                        gripForcesForType.push(...gripAroundStroke);
                    });
                    
                    if (gripForcesForType.length > 0) {
                        const color = type === 'forehand' ? '#e67e22' : type === 'backhand' ? '#9b59b6' : '#27ae60';
                        const chartId = `gripForceChart_${type}`;
                        
                        // Calculate first half and second half averages from stroke instances
                        const sortedStrokes = [...strokeTimes].sort((a, b) => a - b);
                        const firstHalfStrokes = sortedStrokes.slice(0, Math.ceil(sortedStrokes.length / 2));
                        const secondHalfStrokes = sortedStrokes.slice(Math.ceil(sortedStrokes.length / 2));
                        
                        // Get grip force data for first half strokes
                        const firstHalfGrip = [];
                        firstHalfStrokes.forEach(strokeTime => {
                            const windowStart = strokeTime - strokeWindow;
                            const windowEnd = strokeTime + strokeWindow;
                            const gripAroundStroke = gripData.filter(g => {
                                const timeSec = g.timestamp_ms / 1000;
                                return timeSec >= windowStart && timeSec <= windowEnd;
                            });
                            firstHalfGrip.push(...gripAroundStroke.map(g => g.grip_force_N));
                        });
                        
                        // Get grip force data for second half strokes
                        const secondHalfGrip = [];
                        secondHalfStrokes.forEach(strokeTime => {
                            const windowStart = strokeTime - strokeWindow;
                            const windowEnd = strokeTime + strokeWindow;
                            const gripAroundStroke = gripData.filter(g => {
                                const timeSec = g.timestamp_ms / 1000;
                                return timeSec >= windowStart && timeSec <= windowEnd;
                            });
                            secondHalfGrip.push(...gripAroundStroke.map(g => g.grip_force_N));
                        });
                        
                        const firstAvg = firstHalfGrip.length > 0 ? firstHalfGrip.reduce((sum, e) => sum + e, 0) / firstHalfGrip.length : 0;
                        const secondAvg = secondHalfGrip.length > 0 ? secondHalfGrip.reduce((sum, e) => sum + e, 0) / secondHalfGrip.length : 0;
                        
                        const durationChartId = `gripForceDurationChart_${type}`;
                        
                        gripHtml += `
                            <div style="padding: 20px; background: white; border-radius: 6px; border-left: 4px solid ${color}; margin-bottom: 20px;">
                                <h4 style="margin: 0 0 15px 0; color: ${color}; text-transform: capitalize;">${type}</h4>
                                <div style="margin-bottom: 10px;">
                                    <h5 style="margin: 0 0 10px 0; font-size: 1em; color: #666;">Grip Force Trends</h5>
                                    <div style="margin-bottom: 20px; height: 200px;">
                                        <canvas id="${chartId}"></canvas>
                                    </div>
                                </div>
                                <div style="margin-bottom: 20px;">
                                    <h5 style="margin: 0 0 10px 0; font-size: 1em; color: #666;">Duration > 100N per Stroke</h5>
                                    <div style="margin-bottom: 20px; height: 200px;">
                                        <canvas id="${durationChartId}"></canvas>
                                    </div>
                                </div>
                            </div>
                        `;
                    }
                });
                
                if (gripHtml === '') {
                    gripHtml = '<p style="color: #666;">No grip force data available</p>';
                }
                
                gripForceTrendsDiv.innerHTML = gripHtml;
                
                // Create grip force charts showing only peaks around stroke instances
                setTimeout(() => {
                    gripYAxisMode = summaryGripTrendsYAxisMode;
                    ['forehand', 'backhand', 'serve'].forEach(type => {
                        const strokeTimes = strokes.filter(s => s.type === type).map(s => s.time);
                        if (strokeTimes.length === 0) return;
                        
                        const strokeWindow = 0.7; // 700ms window around each stroke
                        const gripForcesForType = [];
                        
                        strokeTimes.forEach(strokeTime => {
                            const windowStart = strokeTime - strokeWindow;
                            const windowEnd = strokeTime + strokeWindow;
                            
                            const gripAroundStroke = gripData.filter(g => {
                                const timeSec = g.timestamp_ms / 1000;
                                return timeSec >= windowStart && timeSec <= windowEnd;
                            }).map(g => ({
                                x: g.timestamp_ms / 1000,
                                y: g.grip_force_N
                            }));
                            
                            gripForcesForType.push(...gripAroundStroke);
                        });
                        
                        if (gripForcesForType.length > 0) {
                            const chartId = `gripForceChart_${type}`;
                            const canvas = document.getElementById(chartId);
                            if (canvas) {
                                const ctx = canvas.getContext('2d');
                                const color = type === 'forehand' ? '#e67e22' : type === 'backhand' ? '#9b59b6' : '#27ae60';
                                
                                // Sort by time
                                gripForcesForType.sort((a, b) => a.x - b.x);
                                
                                // Find y-axis range (use display values for current mode)
                                const gripValues = gripForcesForType.map(g => getGripY(g.y));
                                const gripMin = Math.min(...gripValues);
                                const gripMax = Math.max(...gripValues);
                                const gripRange = gripMax - gripMin;
                                
                                // Create annotations for background shading at stroke instances
                                const annotations = {};
                                strokeTimes.forEach((strokeTime, idx) => {
                                    const windowStart = strokeTime - strokeWindow;
                                    const windowEnd = strokeTime + strokeWindow;
                                    const boxId = `stroke_${type}_${idx}_box`;
                                    annotations[boxId] = {
                                        type: 'box',
                                        xScaleID: 'x',
                                        yScaleID: 'y',
                                        xMin: windowStart,
                                        xMax: windowEnd,
                                        yMin: 'min',
                                        yMax: 'max',
                                        backgroundColor: color + '30',
                                        borderColor: color,
                                        borderWidth: 1
                                    };
                                });
                                
                                const chart = new Chart(ctx, {
                                    type: 'line',
                                    data: {
                                        datasets: [{
                                            label: `${type.charAt(0).toUpperCase() + type.slice(1)} ${getGripYAxisLabel()}`,
                                            data: gripForcesForType.map(g => ({ x: g.x, y: getGripY(g.y) })),
                                            borderColor: color,
                                            backgroundColor: color + '20',
                                            borderWidth: 2,
                                            pointRadius: 0.5,
                                            pointHoverRadius: 3,
                                            tension: 0.3,
                                            fill: true
                                        }]
                                    },
                                    options: {
                                        responsive: true,
                                        maintainAspectRatio: false,
                                        scales: {
                                            x: {
                                                type: 'linear',
                                                title: {
                                                    display: true,
                                                    text: 'Time (s)'
                                                },
                                                min: getTimeAxisRange().min,
                                                max: getTimeAxisRange().max,
                                                ticks: {
                                                    stepSize: 5
                                                }
                                            },
                                            y: {
                                                title: {
                                                    display: true,
                                                    text: getGripYAxisLabel()
                                                },
                                                min: Math.max(0, gripMin - gripRange * 0.1),
                                                max: gripMax + gripRange * 0.1,
                                                ticks: {
                                                    callback: function(value) {
                                                        const v = Number(value);
                                                        if (v === Math.round(v)) return Math.round(v);
                                                        return parseFloat(v.toFixed(1));
                                                    }
                                                }
                                            }
                                        },
                                        plugins: {
                                            legend: {
                                                display: true
                                            },
                                            annotation: {
                                                annotations: annotations
                                            }
                                        }
                                    }
                                });
                                summaryCharts.push(chart);
                                
                                // Create duration chart for this stroke type
                                const durationChartId = `gripForceDurationChart_${type}`;
                                const durationCanvas = document.getElementById(durationChartId);
                                if (durationCanvas) {
                                    const durationCtx = durationCanvas.getContext('2d');
                                    
                                    // Calculate durations > 100N for each stroke
                                    const durationsAbove100N = [];
                                    strokeTimes.forEach(strokeTime => {
                                        const windowStart = strokeTime - strokeWindow;
                                        const windowEnd = strokeTime + strokeWindow;
                                        
                                        const gripAroundStroke = gripData.filter(g => {
                                            const timeSec = g.timestamp_ms / 1000;
                                            return timeSec >= windowStart && timeSec <= windowEnd;
                                        });
                                        
                                        // Find continuous periods where force > 100N
                                        let totalDuration = 0;
                                        let inHighForcePeriod = false;
                                        let periodStart = null;
                                        
                                        for (let i = 0; i < gripAroundStroke.length; i++) {
                                            const currentForce = gripAroundStroke[i].grip_force_N;
                                            const currentTime = gripAroundStroke[i].timestamp_ms / 1000;
                                            
                                            if (currentForce > 100 && !inHighForcePeriod) {
                                                // Start of high force period
                                                inHighForcePeriod = true;
                                                periodStart = currentTime;
                                            } else if (currentForce <= 100 && inHighForcePeriod) {
                                                // End of high force period
                                                if (periodStart !== null) {
                                                    totalDuration += currentTime - periodStart;
                                                }
                                                inHighForcePeriod = false;
                                                periodStart = null;
                                            }
                                        }
                                        
                                        // If still in high force period at the end, add remaining duration
                                        if (inHighForcePeriod && periodStart !== null && gripAroundStroke.length > 0) {
                                            const lastTime = gripAroundStroke[gripAroundStroke.length - 1].timestamp_ms / 1000;
                                            totalDuration += lastTime - periodStart;
                                        }
                                        
                                        durationsAbove100N.push({
                                            x: strokeTime,
                                            y: Math.round(totalDuration * 1000) // Convert to ms, round to avoid float noise on axis
                                        });
                                    });
                                    
                                    // Sort by stroke time
                                    durationsAbove100N.sort((a, b) => a.x - b.x);
                                    
                                    // Find y-axis range
                                    const durationValues = durationsAbove100N.map(d => d.y);
                                    const durationMin = durationValues.length > 0 ? Math.min(...durationValues) : 0;
                                    const durationMax = durationValues.length > 0 ? Math.max(...durationValues) : 100;
                                    const durationRange = durationMax - durationMin || 100;
                                    
                                    // Use scatter chart for exact x-axis alignment (bar charts don't align properly with linear scales)
                                    const durationChart = new Chart(durationCtx, {
                                        type: 'scatter',
                                        data: {
                                            datasets: [{
                                                label: `Duration > 100N (ms)`,
                                                data: durationsAbove100N,
                                                backgroundColor: color + '80',
                                                borderColor: color,
                                                borderWidth: 2,
                                                pointRadius: 6,
                                                pointHoverRadius: 8,
                                                showLine: false
                                            }]
                                        },
                                        options: {
                                            responsive: true,
                                            maintainAspectRatio: false,
                                            scales: {
                                                x: {
                                                    type: 'linear',
                                                    title: {
                                                        display: true,
                                                        text: 'Time (s)'
                                                    },
                                                    min: getTimeAxisRange().min,
                                                    max: getTimeAxisRange().max,
                                                    ticks: {
                                                        stepSize: 5
                                                    }
                                                },
                                                y: {
                                                    title: {
                                                        display: true,
                                                        text: 'Duration > 100N (ms)'
                                                    },
                                                    min: Math.max(0, durationMin - durationRange * 0.1),
                                                    max: durationMax + durationRange * 0.1,
                                                    ticks: {
                                                        callback: function(value) {
                                                            const v = Number(value);
                                                            if (v === Math.round(v)) return Math.round(v);
                                                            return parseFloat(v.toFixed(1));
                                                        }
                                                    }
                                                }
                                            },
                                            plugins: {
                                                legend: {
                                                    display: true
                                                },
                                                tooltip: {
                                                    callbacks: {
                                                        label: function(context) {
                                                            return `Duration: ${context.parsed.y.toFixed(1)} ms (${(context.parsed.y / 1000).toFixed(3)} s)`;
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    });
                                    summaryCharts.push(durationChart);
                                }
                            }
                        }
                    });
                }, 200);
            }
        }
        
        // 4. Efficiency and Grip Force Analysis by Pain Level (Zoomed: ±5 seconds around each pain event)
        const efficiencyByPainDiv = document.getElementById('efficiencyByPain');
        if (efficiencyByPainDiv && painData.length > 0) {
            let html = '';
            
            // For each pain event, show strokes within ±5 seconds
            painData.forEach((pain, painIndex) => {
                const painTime = pain.timestamp_ms / 1000;
                const painLevel = pain.pain_level;
                const windowStart = painTime - 5;
                const windowEnd = painTime + 5;
                
                // Get strokes within ±2 seconds of this pain event
                const strokesNearPain = kinematicEfficiencyData.filter(d => {
                    const strokeTime = parseFloat(d.time);
                    return strokeTime >= windowStart && strokeTime <= windowEnd;
                });
                
                // Get grip force data for strokes near this pain event
                const gripForcesNearPain = [];
                strokesNearPain.forEach(d => {
                    const strokeTime = parseFloat(d.time);
                    const strokeTimeMs = strokeTime * 1000;
                    const window = 50; // 50ms window
                    const gripAtStroke = gripData.filter(g => 
                        Math.abs(g.timestamp_ms - strokeTimeMs) < window
                    );
                    
                    if (gripAtStroke.length > 0) {
                        const avgGrip = gripAtStroke.reduce((sum, g) => sum + g.grip_force_N, 0) / gripAtStroke.length;
                        gripForcesNearPain.push({
                            time: strokeTime,
                            gripForce: avgGrip
                        });
                    }
                });
                
                if (strokesNearPain.length > 0) {
                    const efficiencies = strokesNearPain.map(d => parseFloat(d.kinematic_efficiency_percent));
                    const avgEfficiency = efficiencies.reduce((sum, e) => sum + e, 0) / efficiencies.length;
                    const minEfficiency = Math.min(...efficiencies);
                    const maxEfficiency = Math.max(...efficiencies);
                    
                    const avgGrip = gripForcesNearPain.length > 0 
                        ? gripForcesNearPain.reduce((sum, g) => sum + g.gripForce, 0) / gripForcesNearPain.length 
                        : 0;
                    const minGrip = gripForcesNearPain.length > 0 ? Math.min(...gripForcesNearPain.map(g => g.gripForce)) : 0;
                    const maxGrip = gripForcesNearPain.length > 0 ? Math.max(...gripForcesNearPain.map(g => g.gripForce)) : 0;
                    
                    // Color based on pain level
                    const intensity = painLevel / 10;
                    const color = `rgba(${255 * intensity}, ${255 * (1 - intensity)}, 0, 0.8)`;
                    const chartIdEfficiency = `painEfficiencyChart_${painIndex}`;
                    const chartIdGrip = `painGripChart_${painIndex}`;
                    
                    html += `
                        <div style="padding: 20px; background: white; border-radius: 6px; border-left: 4px solid ${color}; margin-bottom: 20px;">
                            <h4 style="margin: 0 0 15px 0;">
                                <span style="color: ${color};">Pain Level ${painLevel}</span>
                                <span style="color: #666; font-size: 0.8em; font-weight: normal; margin-left: 10px;">
                                    at ${painTime.toFixed(1)}s (${strokesNearPain.length} strokes within ±5s)
                                </span>
                            </h4>
                            
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px;">
                                <div>
                                    <h5 style="margin: 0 0 10px 0; color: #666;">Efficiency</h5>
                                    <div style="height: 150px;">
                                        <canvas id="${chartIdEfficiency}"></canvas>
                                    </div>
                                    <div style="margin-top: 10px; font-size: 0.9em; color: #666;">
                                        Avg: ${avgEfficiency.toFixed(1)}% | Range: ${minEfficiency.toFixed(1)}% - ${maxEfficiency.toFixed(1)}%
                                    </div>
                                </div>
                                <div>
                                    <h5 style="margin: 0 0 10px 0; color: #666;">Grip Force</h5>
                                    <div style="height: 150px;">
                                        <canvas id="${chartIdGrip}"></canvas>
                                    </div>
                                    <div style="margin-top: 10px; font-size: 0.9em; color: #666;">
                                        Avg: ${getGripY(avgGrip).toFixed(1)} ${gripYAxisMode === 'percent' ? '%' : 'N'} | Range: ${getGripY(minGrip).toFixed(1)} - ${getGripY(maxGrip).toFixed(1)} ${gripYAxisMode === 'percent' ? '%' : 'N'}
                                    </div>
                                </div>
                            </div>
                        </div>
                    `;
                }
            });
            
            if (html === '') {
                html = '<p style="color: #666;">No strokes found within ±5 seconds of pain events. Add pain notes to see zoomed analysis.</p>';
            }
            
            efficiencyByPainDiv.innerHTML = html;
            
            // Create charts for each pain event
            setTimeout(() => {
                gripYAxisMode = summaryGripByPainYAxisMode;
                painData.forEach((pain, painIndex) => {
                    const painTime = pain.timestamp_ms / 1000;
                    const painLevel = pain.pain_level;
                    const windowStart = painTime - 5;
                    const windowEnd = painTime + 5;
                    
                    // Efficiency chart
                    const strokesNearPain = kinematicEfficiencyData.filter(d => {
                        const strokeTime = parseFloat(d.time);
                        return strokeTime >= windowStart && strokeTime <= windowEnd;
                    });
                    
                    const chartIdEfficiency = `painEfficiencyChart_${painIndex}`;
                    const canvasEfficiency = document.getElementById(chartIdEfficiency);
                    if (canvasEfficiency) {
                        const ctx = canvasEfficiency.getContext('2d');
                        
                        // Color code by stroke type
                        const efficiencyDataByType = {
                            forehand: [],
                            backhand: [],
                            serve: []
                        };
                        
                        strokesNearPain.forEach(d => {
                            const type = d.type;
                            if (efficiencyDataByType[type]) {
                                efficiencyDataByType[type].push({
                                    x: parseFloat(d.time),
                                    y: parseFloat(d.kinematic_efficiency_percent)
                                });
                            }
                        });
                        
                        const datasets = [];
                        const colors = {
                            forehand: '#e67e22',
                            backhand: '#9b59b6',
                            serve: '#27ae60'
                        };
                        
                        ['forehand', 'backhand', 'serve'].forEach(strokeType => {
                            if (efficiencyDataByType[strokeType].length > 0) {
                                datasets.push({
                                    label: `${strokeType.charAt(0).toUpperCase() + strokeType.slice(1)} Efficiency (%)`,
                                    data: efficiencyDataByType[strokeType],
                                    backgroundColor: colors[strokeType],
                                    borderColor: colors[strokeType],
                                    pointRadius: 6,
                                    pointHoverRadius: 8
                                });
                            }
                        });
                        
                        // Add pain event line
                        datasets.push({
                            label: 'Pain Event',
                            type: 'line',
                            data: [
                                { x: painTime, y: 0 },
                                { x: painTime, y: 120 }
                            ],
                            borderColor: '#000',
                            backgroundColor: 'transparent',
                            borderWidth: 3,
                            pointRadius: 0,
                            tension: 0
                        });
                        
                        const chart = new Chart(ctx, {
                            type: 'scatter',
                            data: {
                                datasets: datasets
                            },
                            options: {
                                responsive: true,
                                maintainAspectRatio: false,
                                scales: {
                                    x: {
                                        type: 'linear',
                                        title: {
                                            display: true,
                                            text: 'Time (s)'
                                        },
                                        min: windowStart,
                                        max: windowEnd
                                    },
                                    y: {
                                        title: {
                                            display: true,
                                            text: 'Efficiency (%)'
                                        },
                                        min: 0,
                                        max: 120
                                    }
                                },
                                plugins: {
                                    legend: {
                                        display: true
                                    },
                                    annotation: {
                                        annotations: {
                                            painLine: {
                                                type: 'line',
                                                xMin: painTime,
                                                xMax: painTime,
                                                borderColor: '#000',
                                                borderWidth: 3,
                                                label: {
                                                    content: `Pain Level ${painLevel}`,
                                                    enabled: true,
                                                    position: 'start',
                                                    backgroundColor: 'rgba(0,0,0,0.8)',
                                                    color: '#fff'
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        });
                    }
                    
                    // Grip force chart - show continuous data within ±5s window
                    const chartIdGrip = `painGripChart_${painIndex}`;
                    const canvasGrip = document.getElementById(chartIdGrip);
                    if (canvasGrip) {
                        // Get continuous grip force data within the window
                        const gripForcesNearPain = gripData.filter(g => {
                            const timeSec = g.timestamp_ms / 1000;
                            return timeSec >= windowStart && timeSec <= windowEnd;
                        }).map(g => ({
                            x: g.timestamp_ms / 1000,
                            y: getGripY(g.grip_force_N)
                        }));
                        
                        if (gripForcesNearPain.length > 0) {
                            const ctx = canvasGrip.getContext('2d');
                            const gripValues = gripForcesNearPain.map(g => g.y);
                            const gripMin = Math.min(...gripValues);
                            const gripMax = Math.max(...gripValues);
                            const gripRange = gripMax - gripMin;
                            
                            // Downsample for performance (use raw then convert for display)
                            const downsampledGrip = downsampleData(
                                gripData.filter(g => {
                                    const t = g.timestamp_ms / 1000;
                                    return t >= windowStart && t <= windowEnd;
                                }),
                                1000
                            ).map(d => ({ x: d.timestamp_ms / 1000, y: getGripY(d.grip_force_N) }));
                            
                            const chart = new Chart(ctx, {
                                type: 'line',
                                data: {
                                    datasets: [{
                                        label: getGripYAxisLabel(),
                                        data: downsampledGrip,
                                        backgroundColor: 'rgba(52, 152, 219, 0.1)',
                                        borderColor: '#3498db',
                                        borderWidth: 2,
                                        pointRadius: 0,
                                        tension: 0.3,
                                        fill: true
                                    }, {
                                        label: 'Pain Event',
                                        type: 'line',
                                        data: [
                                            { x: painTime, y: Math.max(0, gripMin - gripRange * 0.1) },
                                            { x: painTime, y: gripMax + gripRange * 0.1 }
                                        ],
                                        borderColor: '#000',
                                        backgroundColor: 'transparent',
                                        borderWidth: 3,
                                        pointRadius: 0,
                                        tension: 0
                                    }]
                                },
                                options: {
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    scales: {
                                        x: {
                                            type: 'linear',
                                            title: {
                                                display: true,
                                                text: 'Time (s)'
                                            },
                                            min: windowStart,
                                            max: windowEnd
                                        },
                                        y: {
                                            title: {
                                                display: true,
                                                text: getGripYAxisLabel()
                                            },
                                            min: Math.max(0, gripMin - gripRange * 0.1),
                                            max: gripMax + gripRange * 0.1
                                        }
                                    },
                                    plugins: {
                                        legend: {
                                            display: true
                                        },
                                        annotation: {
                                            annotations: {
                                                painLine: {
                                                    type: 'line',
                                                    xMin: painTime,
                                                    xMax: painTime,
                                                    borderColor: '#000',
                                                    borderWidth: 3,
                                                    label: {
                                                        content: `Pain Level ${painLevel}`,
                                                        enabled: true,
                                                        position: 'start'
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            });
                        }
                    }
                });
            }, 300);
        } else if (efficiencyByPainDiv) {
            efficiencyByPainDiv.innerHTML = '<p style="color: #666;">No pain data available for analysis. Add pain notes to see zoomed analysis around pain events.</p>';
        }
    }
}

// Store all sessions summary charts
let allSessionsCharts = [];

// Load and display all sessions summary
async function loadAllSessionsSummary() {
    // Destroy existing charts
    allSessionsCharts.forEach(chart => {
        if (chart) chart.destroy();
    });
    allSessionsCharts = [];
    
    if (!sessionsConfig || !sessionsConfig.sessions) {
        console.error('Sessions config not loaded');
        return;
    }
    
    const sessionMetrics = [];
    
    // Load data for each session
    for (const session of sessionsConfig.sessions) {
        try {
            const sessionFolder = session.folder;
            const sessionDate = session.name.split(' - ')[0]; // Extract date from name
            
            // Load data files (use grip_force_total.csv when available for speed; fallback to grid)
            const [gripTotalResponse, strokeResponse, efficiencyResponse, calibrationResponse] = await Promise.all([
                fetch(`${sessionFolder}/grip_force_total.csv`),
                fetch(`${sessionFolder}/stroke_data.csv`),
                fetch(`${sessionFolder}/kinematic_efficiency_data.csv`),
                fetch(`${sessionFolder}/calibration.csv`)
            ]);
            
            if (!strokeResponse.ok || !efficiencyResponse.ok) {
                console.warn(`Skipping session ${session.name} - missing data files`);
                continue;
            }
            
            const strokeText = await strokeResponse.text();
            const efficiencyText = await efficiencyResponse.text();
            const strokeData = parseCSV(strokeText, ['time', 'type'], ['type']);
            const efficiencyData = parseCSV(efficiencyText, ['stroke_index', 'time', 'type', 'backswing_end', 'peak_velocity_time', 'impact_time', 'ipd', 'ttpv', 'kinematic_efficiency_percent'], ['type']);
            
            let gripData;
            if (gripTotalResponse.ok) {
                const gripTotalText = await gripTotalResponse.text();
                gripData = parseCSV(gripTotalText, ['timestamp_ms', 'grip_force_N']);
            } else {
                const gripGridResponse = await fetch(`${sessionFolder}/grip_force_grid_data.csv`);
                if (!gripGridResponse.ok) {
                    console.warn(`Skipping session ${session.name} - no grip data`);
                    continue;
                }
                const gripGridText = await gripGridResponse.text();
                const gripGridData = parseCSV(gripGridText, ['timestamp_ms', 'row', 'column', 'grip_force_N']);
                const gripForceMap = new Map();
                gripGridData.forEach(row => {
                    const timestamp = row.timestamp_ms;
                    if (!gripForceMap.has(timestamp)) gripForceMap.set(timestamp, []);
                    gripForceMap.get(timestamp).push(row.grip_force_N);
                });
                gripData = [];
                gripForceMap.forEach((forces, timestamp) => {
                    gripData.push({ timestamp_ms: timestamp, grip_force_N: forces.reduce((s, f) => s + f, 0) });
                });
            }
            gripData.sort((a, b) => a.timestamp_ms - b.timestamp_ms);
            
            // Calibration: pre/post average max grip strength (3 trials each)
            let calibrationPreAvg = null;
            let calibrationPostAvg = null;
            if (calibrationResponse.ok) {
                try {
                    const calText = await calibrationResponse.text();
                    const calData = parseCSV(calText, ['phase', 'trial', 'sum'], ['phase']);
                    const preTrials = calData.filter(r => String(r.phase).toLowerCase() === 'pre');
                    const postTrials = calData.filter(r => String(r.phase).toLowerCase() === 'post');
                    if (preTrials.length) calibrationPreAvg = preTrials.reduce((s, r) => s + parseFloat(r.sum), 0) / preTrials.length;
                    if (postTrials.length) calibrationPostAvg = postTrials.reduce((s, r) => s + parseFloat(r.sum), 0) / postTrials.length;
                } catch (e) {
                    console.warn(`Could not parse calibration for ${session.name}:`, e);
                }
            }

            // Calculate metrics for each stroke type
            const metrics = {
                date: sessionDate,
                calibrationPreAvg,
                calibrationPostAvg,
                forehand: {},
                backhand: {},
                serve: {}
            };
            
            ['forehand', 'backhand', 'serve'].forEach(type => {
                const typeStrokes = strokeData.filter(s => s.type === type);
                if (typeStrokes.length === 0) {
                    // Initialize with zeros if no strokes of this type
                    metrics[type] = {
                        calibrationPreAvg,
                        avgGripForce: 0,
                        sdGripForce: 0,
                        maxGripForce: 0,
                        avgDuration: 0,
                        sdDuration: 0,
                        avgEfficiency: 0,
                        sdEfficiency: 0,
                        efficiencyDrop: 0,
                        maxForceDrop: 0,
                        durationDrop: 0
                    };
                    return;
                }
                
                metrics[type].calibrationPreAvg = calibrationPreAvg;
                // Average grip force
                const gripForces = [];
                const strokeWindow = 0.7;
                typeStrokes.forEach(stroke => {
                    const strokeTime = stroke.time;
                    const windowStart = strokeTime - strokeWindow;
                    const windowEnd = strokeTime + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    gripForces.push(...gripAroundStroke.map(g => g.grip_force_N));
                });
                metrics[type].avgGripForce = gripForces.length > 0 
                    ? gripForces.reduce((sum, f) => sum + f, 0) / gripForces.length 
                    : 0;
                
                // Standard deviation of grip force
                if (gripForces.length > 1) {
                    const avg = metrics[type].avgGripForce;
                    const variance = gripForces.reduce((sum, f) => sum + Math.pow(f - avg, 2), 0) / gripForces.length;
                    metrics[type].sdGripForce = Math.sqrt(variance);
                } else {
                    metrics[type].sdGripForce = 0;
                }
                
                // Max grip force
                metrics[type].maxGripForce = gripForces.length > 0 ? Math.max(...gripForces) : 0;
                
                // Average duration > 100N
                const durations = [];
                typeStrokes.forEach(stroke => {
                    const strokeTime = stroke.time;
                    const windowStart = strokeTime - strokeWindow;
                    const windowEnd = strokeTime + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    
                    let totalDuration = 0;
                    let inHighForcePeriod = false;
                    let periodStart = null;
                    
                    for (let i = 0; i < gripAroundStroke.length; i++) {
                        const currentForce = gripAroundStroke[i].grip_force_N;
                        const currentTime = gripAroundStroke[i].timestamp_ms / 1000;
                        
                        if (currentForce > 100 && !inHighForcePeriod) {
                            inHighForcePeriod = true;
                            periodStart = currentTime;
                        } else if (currentForce <= 100 && inHighForcePeriod) {
                            if (periodStart !== null) {
                                totalDuration += currentTime - periodStart;
                            }
                            inHighForcePeriod = false;
                            periodStart = null;
                        }
                    }
                    
                    if (inHighForcePeriod && periodStart !== null && gripAroundStroke.length > 0) {
                        const lastTime = gripAroundStroke[gripAroundStroke.length - 1].timestamp_ms / 1000;
                        totalDuration += lastTime - periodStart;
                    }
                    
                    durations.push(totalDuration * 1000); // Convert to ms
                });
                metrics[type].avgDuration = durations.length > 0 
                    ? durations.reduce((sum, d) => sum + d, 0) / durations.length 
                    : 0;
                
                // Standard deviation of duration
                if (durations.length > 1) {
                    const avg = metrics[type].avgDuration;
                    const variance = durations.reduce((sum, d) => sum + Math.pow(d - avg, 2), 0) / durations.length;
                    metrics[type].sdDuration = Math.sqrt(variance);
                } else {
                    metrics[type].sdDuration = 0;
                }
                
                // Average efficiency - match strokes to efficiency data by time
                const typeEfficiencyValues = [];
                typeStrokes.forEach(stroke => {
                    const matchingEff = efficiencyData.find(e => {
                        const effTime = parseFloat(e.time);
                        return Math.abs(effTime - stroke.time) < 0.1;
                    });
                    if (matchingEff) {
                        typeEfficiencyValues.push(parseFloat(matchingEff.kinematic_efficiency_percent));
                    }
                });
                metrics[type].avgEfficiency = typeEfficiencyValues.length > 0
                    ? typeEfficiencyValues.reduce((sum, e) => sum + e, 0) / typeEfficiencyValues.length
                    : 0;
                
                // Standard deviation of efficiency
                if (typeEfficiencyValues.length > 1) {
                    const avg = metrics[type].avgEfficiency;
                    const variance = typeEfficiencyValues.reduce((sum, e) => sum + Math.pow(e - avg, 2), 0) / typeEfficiencyValues.length;
                    metrics[type].sdEfficiency = Math.sqrt(variance);
                } else {
                    metrics[type].sdEfficiency = 0;
                }
                
                // First half vs second half calculations (split strokes in half)
                const sortedStrokes = [...typeStrokes].sort((a, b) => a.time - b.time);
                const firstHalfStrokes = sortedStrokes.slice(0, Math.ceil(sortedStrokes.length / 2));
                const secondHalfStrokes = sortedStrokes.slice(Math.ceil(sortedStrokes.length / 2));
                
                // Efficiency drop - match strokes to efficiency data by time
                // First, get all strokes of this type and their times
                const firstHalfEfficiencies = [];
                firstHalfStrokes.forEach(stroke => {
                    // Find efficiency data point closest to this stroke time
                    const matchingEff = efficiencyData.find(e => {
                        const effTime = parseFloat(e.time);
                        return Math.abs(effTime - stroke.time) < 0.1;
                    });
                    if (matchingEff) {
                        firstHalfEfficiencies.push(parseFloat(matchingEff.kinematic_efficiency_percent));
                    }
                });
                
                const secondHalfEfficiencies = [];
                secondHalfStrokes.forEach(stroke => {
                    // Find efficiency data point closest to this stroke time
                    const matchingEff = efficiencyData.find(e => {
                        const effTime = parseFloat(e.time);
                        return Math.abs(effTime - stroke.time) < 0.1;
                    });
                    if (matchingEff) {
                        secondHalfEfficiencies.push(parseFloat(matchingEff.kinematic_efficiency_percent));
                    }
                });
                
                const firstHalfAvgEff = firstHalfEfficiencies.length > 0
                    ? firstHalfEfficiencies.reduce((sum, e) => sum + e, 0) / firstHalfEfficiencies.length
                    : 0;
                const secondHalfAvgEff = secondHalfEfficiencies.length > 0
                    ? secondHalfEfficiencies.reduce((sum, e) => sum + e, 0) / secondHalfEfficiencies.length
                    : 0;
                metrics[type].efficiencyDrop = firstHalfAvgEff - secondHalfAvgEff;
                
                console.log(`${sessionDate} - ${type}: ${firstHalfStrokes.length} first half, ${secondHalfStrokes.length} second half strokes`);
                console.log(`  Efficiency: First half avg=${firstHalfAvgEff.toFixed(1)}% (${firstHalfEfficiencies.length} matches), Second half avg=${secondHalfAvgEff.toFixed(1)}% (${secondHalfEfficiencies.length} matches), Drop=${metrics[type].efficiencyDrop.toFixed(1)}%`);
                
                console.log(`${sessionDate} - ${type}: First half avg: ${firstHalfAvgEff.toFixed(1)}%, Second half avg: ${secondHalfAvgEff.toFixed(1)}%, Drop: ${metrics[type].efficiencyDrop.toFixed(1)}%`);
                
                // Max force drop
                const firstHalfGripForces = [];
                const secondHalfGripForces = [];
                firstHalfStrokes.forEach(stroke => {
                    const windowStart = stroke.time - strokeWindow;
                    const windowEnd = stroke.time + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    firstHalfGripForces.push(...gripAroundStroke.map(g => g.grip_force_N));
                });
                secondHalfStrokes.forEach(stroke => {
                    const windowStart = stroke.time - strokeWindow;
                    const windowEnd = stroke.time + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    secondHalfGripForces.push(...gripAroundStroke.map(g => g.grip_force_N));
                });
                
                const firstHalfMaxForce = firstHalfGripForces.length > 0 ? Math.max(...firstHalfGripForces) : 0;
                const secondHalfMaxForce = secondHalfGripForces.length > 0 ? Math.max(...secondHalfGripForces) : 0;
                metrics[type].maxForceDrop = firstHalfMaxForce - secondHalfMaxForce;
                
                // Duration > 100N drop
                const firstHalfDurations = [];
                const secondHalfDurations = [];
                
                firstHalfStrokes.forEach(stroke => {
                    const strokeTime = stroke.time;
                    const windowStart = strokeTime - strokeWindow;
                    const windowEnd = strokeTime + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    
                    let totalDuration = 0;
                    let inHighForcePeriod = false;
                    let periodStart = null;
                    
                    for (let i = 0; i < gripAroundStroke.length; i++) {
                        const currentForce = gripAroundStroke[i].grip_force_N;
                        const currentTime = gripAroundStroke[i].timestamp_ms / 1000;
                        
                        if (currentForce > 100 && !inHighForcePeriod) {
                            inHighForcePeriod = true;
                            periodStart = currentTime;
                        } else if (currentForce <= 100 && inHighForcePeriod) {
                            if (periodStart !== null) {
                                totalDuration += currentTime - periodStart;
                            }
                            inHighForcePeriod = false;
                            periodStart = null;
                        }
                    }
                    
                    if (inHighForcePeriod && periodStart !== null && gripAroundStroke.length > 0) {
                        const lastTime = gripAroundStroke[gripAroundStroke.length - 1].timestamp_ms / 1000;
                        totalDuration += lastTime - periodStart;
                    }
                    
                    firstHalfDurations.push(totalDuration * 1000);
                });
                
                secondHalfStrokes.forEach(stroke => {
                    const strokeTime = stroke.time;
                    const windowStart = strokeTime - strokeWindow;
                    const windowEnd = strokeTime + strokeWindow;
                    const gripAroundStroke = gripData.filter(g => {
                        const timeSec = g.timestamp_ms / 1000;
                        return timeSec >= windowStart && timeSec <= windowEnd;
                    });
                    
                    let totalDuration = 0;
                    let inHighForcePeriod = false;
                    let periodStart = null;
                    
                    for (let i = 0; i < gripAroundStroke.length; i++) {
                        const currentForce = gripAroundStroke[i].grip_force_N;
                        const currentTime = gripAroundStroke[i].timestamp_ms / 1000;
                        
                        if (currentForce > 100 && !inHighForcePeriod) {
                            inHighForcePeriod = true;
                            periodStart = currentTime;
                        } else if (currentForce <= 100 && inHighForcePeriod) {
                            if (periodStart !== null) {
                                totalDuration += currentTime - periodStart;
                            }
                            inHighForcePeriod = false;
                            periodStart = null;
                        }
                    }
                    
                    if (inHighForcePeriod && periodStart !== null && gripAroundStroke.length > 0) {
                        const lastTime = gripAroundStroke[gripAroundStroke.length - 1].timestamp_ms / 1000;
                        totalDuration += lastTime - periodStart;
                    }
                    
                    secondHalfDurations.push(totalDuration * 1000);
                });
                
                const firstHalfAvgDuration = firstHalfDurations.length > 0
                    ? firstHalfDurations.reduce((sum, d) => sum + d, 0) / firstHalfDurations.length
                    : 0;
                const secondHalfAvgDuration = secondHalfDurations.length > 0
                    ? secondHalfDurations.reduce((sum, d) => sum + d, 0) / secondHalfDurations.length
                    : 0;
                metrics[type].durationDrop = firstHalfAvgDuration - secondHalfAvgDuration;
            });
            
            sessionMetrics.push(metrics);
        } catch (error) {
            console.error(`Error loading session ${session.name}:`, error);
        }
    }
    
    // Sort by date
    sessionMetrics.sort((a, b) => new Date(a.date) - new Date(b.date));
    allSessionsMetrics = sessionMetrics;
    
    console.log('Session metrics loaded:', sessionMetrics.length, 'sessions');
    if (sessionMetrics.length > 0) {
        console.log('Sample metrics:', sessionMetrics[0]);
        console.log('Sample date:', sessionMetrics[0].date);
        console.log('Forehand data:', sessionMetrics[0].forehand);
        console.log('Backhand data:', sessionMetrics[0].backhand);
        console.log('Serve data:', sessionMetrics[0].serve);
        console.log('Forehand efficiency drop:', sessionMetrics[0].forehand?.efficiencyDrop);
        console.log('Backhand efficiency drop:', sessionMetrics[0].backhand?.efficiencyDrop);
        console.log('Serve efficiency drop:', sessionMetrics[0].serve?.efficiencyDrop);
    } else {
        console.error('No session metrics loaded!');
    }
    
    // Create charts with a small delay to ensure DOM is ready
    setTimeout(() => {
        createAllSessionsCharts(sessionMetrics);
    }, 200);
}

// Create charts for all sessions summary
function createAllSessionsCharts(sessionMetrics) {
    gripYAxisMode = allSessionsGripYAxisMode;
    if (sessionMetrics.length === 0) {
        console.error('No session metrics to display');
        return;
    }
    
    // Convert dates to timestamps for x-axis
    const dates = sessionMetrics.map(m => {
        const dateStr = m.date;
        const date = new Date(dateStr);
        const timestamp = date.getTime();
        console.log(`Date conversion: "${dateStr}" -> Date(${date}) -> timestamp(${timestamp})`);
        if (isNaN(timestamp)) {
            console.error('Invalid date:', dateStr, 'parsed as:', date);
            return new Date().getTime(); // Fallback to current time
        }
        return timestamp;
    });
    
    console.log('Dates array:', dates);
    
    const strokeTypes = ['forehand', 'backhand', 'serve'];
    const strokeColors = {
        forehand: '#e67e22',
        backhand: '#9b59b6',
        serve: '#27ae60'
    };
    
    // Helper to create chart with error bars for standard deviation
    const createChart = (canvasId, yLabel, getValue, getSD) => {
        const ctx = document.getElementById(canvasId)?.getContext('2d');
        if (!ctx) {
            console.error('Canvas not found:', canvasId);
            return;
        }
        
        const datasets = strokeTypes.map(type => {
            const data = sessionMetrics.map((m, i) => {
                const typeData = m[type];
                if (!typeData || Object.keys(typeData).length === 0) {
                    return null;
                }
                const value = getValue(typeData);
                if (value === undefined || value === null || isNaN(value)) {
                    console.warn(`Invalid value for ${type} in session ${i} (${m.date}), typeData:`, typeData, 'getValue result:', value);
                    return null;
                }
                const sd = getSD ? (getSD(typeData) || 0) : 0;
                const dataPoint = { 
                    x: dates[i], 
                    y: value,
                    yMin: value - sd,
                    yMax: value + sd
                };
                if (i === 0) {
                    console.log(`Sample data point for ${type}:`, dataPoint, 'from typeData:', typeData);
                }
                return dataPoint;
            }).filter(d => d !== null && !isNaN(d.x) && !isNaN(d.y));
            
            console.log(`Dataset for ${type}:`, data.length, 'valid points');
            if (data.length > 0) {
                console.log(`  First: x=${new Date(data[0].x).toLocaleDateString()}, y=${data[0].y.toFixed(2)}`);
                console.log(`  Last: x=${new Date(data[data.length - 1].x).toLocaleDateString()}, y=${data[data.length - 1].y.toFixed(2)}`);
            } else {
                console.warn(`  No valid data points for ${type}!`);
            }
            
            return {
                label: type.charAt(0).toUpperCase() + type.slice(1),
                data: data,
                borderColor: strokeColors[type],
                backgroundColor: strokeColors[type] + '40',
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 4,
                pointHoverRadius: 6
            };
        });
        
        console.log('Datasets created:', datasets.length, 'datasets');
        
        // Calculate y-axis range including error bars if SD is provided
        let yMin = undefined;
        let yMax = undefined;
        if (getSD) {
            let min = Infinity;
            let max = -Infinity;
            datasets.forEach(dataset => {
                dataset.data.forEach(point => {
                    if (point.yMin !== undefined) min = Math.min(min, point.yMin);
                    if (point.yMax !== undefined) max = Math.max(max, point.yMax);
                });
            });
            if (min !== Infinity && max !== -Infinity) {
                const range = max - min;
                yMin = min - range * 0.1;
                yMax = max + range * 0.1;
            }
        }
        
        const chart = new Chart(ctx, {
            type: 'line',
            data: { datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        type: 'linear',
                        title: { display: true, text: 'Date' },
                        ticks: {
                            callback: function(value) {
                                const date = new Date(value);
                                return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                            }
                        }
                    },
                    y: {
                        title: { display: true, text: yLabel },
                        min: yMin,
                        max: yMax
                    }
                },
                plugins: {
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                const point = context.raw;
                                const value = point.y;
                                if (point.yMax !== undefined && point.yMin !== undefined && point.yMax !== point.yMin) {
                                    const sd = point.yMax - point.y;
                                    return `${context.dataset.label}: ${value.toFixed(2)} ± ${sd.toFixed(2)}`;
                                }
                                return `${context.dataset.label}: ${value.toFixed(2)}`;
                            }
                        }
                    }
                }
            },
            plugins: [{
                id: 'errorBars',
                afterDatasetsDraw: (chart) => {
                    const ctx = chart.ctx;
                    chart.data.datasets.forEach((dataset, datasetIndex) => {
                        const meta = chart.getDatasetMeta(datasetIndex);
                        const color = dataset.borderColor;
                        
                        meta.data.forEach((point, index) => {
                            const dataPoint = dataset.data[index];
                            if (dataPoint && dataPoint.yMin !== undefined && dataPoint.yMax !== undefined && dataPoint.yMax !== dataPoint.yMin) {
                                const x = point.x;
                                const yMin = chart.scales.y.getPixelForValue(dataPoint.yMin);
                                const yMax = chart.scales.y.getPixelForValue(dataPoint.yMax);
                                
                                ctx.save();
                                ctx.strokeStyle = color;
                                ctx.lineWidth = 1;
                                
                                // Draw vertical error bar
                                ctx.beginPath();
                                ctx.moveTo(x, yMin);
                                ctx.lineTo(x, yMax);
                                ctx.stroke();
                                
                                // Draw horizontal caps
                                const capWidth = 4;
                                ctx.beginPath();
                                ctx.moveTo(x - capWidth, yMin);
                                ctx.lineTo(x + capWidth, yMin);
                                ctx.stroke();
                                
                                ctx.beginPath();
                                ctx.moveTo(x - capWidth, yMax);
                                ctx.lineTo(x + capWidth, yMax);
                                ctx.stroke();
                                
                                ctx.restore();
                            }
                        });
                    });
                }
            }]
        });
        allSessionsCharts.push(chart);
    };
    
    // Create all charts (with SD for averages, without SD for drops)
    // Grip force charts use current Y-axis mode (N or % max grip per session)
    console.log('=== Creating individual charts ===');
    console.log('Chart 1: Grip Force');
    createChart('allSessionsGripForceChart', getGripYAxisLabel(),
        typeData => getGripY(typeData.avgGripForce, typeData.calibrationPreAvg),
        typeData => (typeData.calibrationPreAvg != null && gripYAxisMode === 'percent') ? (typeData.sdGripForce / typeData.calibrationPreAvg) * 100 : typeData.sdGripForce);
    console.log('Chart 2: Duration');
    createChart('allSessionsDurationChart', 'Average Duration > 100N (ms)', m => m.avgDuration, m => m.sdDuration);
    console.log('Chart 3: Efficiency');
    createChart('allSessionsEfficiencyChart', 'Average Efficiency (%)', m => m.avgEfficiency, m => m.sdEfficiency);
    console.log('Chart 4: Efficiency Drop');
    createChart('allSessionsEfficiencyDropChart', 'Efficiency Drop (First Half - Second Half) (%)', m => m.efficiencyDrop);
    console.log('Chart 5: Max Force Drop');
    createChart('allSessionsMaxForceDropChart', getGripYAxisLabel(),
        typeData => getGripY(typeData.maxForceDrop, typeData.calibrationPreAvg));
    console.log('Chart 6: Duration Drop');
    createChart('allSessionsDurationDropChart', 'Duration > 100N Drop (First Half - Second Half) (ms)', m => m.durationDrop);

    // Max Grip Strength (Pre vs Post) by Session
    const calCtx = document.getElementById('allSessionsCalibrationChart')?.getContext('2d');
    if (calCtx) {
        const preData = sessionMetrics.map((m, i) => {
            const v = m.calibrationPreAvg;
            return (v != null && !isNaN(v)) ? { x: dates[i], y: v } : null;
        }).filter(d => d !== null);
        const postData = sessionMetrics.map((m, i) => {
            const v = m.calibrationPostAvg;
            return (v != null && !isNaN(v)) ? { x: dates[i], y: v } : null;
        }).filter(d => d !== null);
        const calChart = new Chart(calCtx, {
            type: 'line',
            data: {
                datasets: [
                    { label: 'Pre-session (avg)', data: preData, borderColor: '#3498db', backgroundColor: 'rgba(52, 152, 219, 0.2)', borderWidth: 2, tension: 0.3, pointRadius: 5 },
                    { label: 'Post-session (avg)', data: postData, borderColor: '#e74c3c', backgroundColor: 'rgba(231, 76, 60, 0.2)', borderWidth: 2, tension: 0.3, pointRadius: 5 }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        type: 'linear',
                        title: { display: true, text: 'Date' },
                        ticks: {
                            callback: function(value) {
                                return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                            }
                        }
                    },
                    y: { title: { display: true, text: 'Max Grip Strength (N)' } }
                }
            }
        });
        allSessionsCharts.push(calChart);
    }

    console.log('=== All charts created. Total charts:', allSessionsCharts.length, '===');
}
