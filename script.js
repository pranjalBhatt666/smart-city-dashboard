/* CONFIG */
const CONFIG = {
  OPENWEATHER_KEY: "6ce5cd28933946856a8bcf8b846ff0d8",
  WAQI_KEY: "18b3ed47bb811a843aa8d8d620ebe049afa85992" // get from https://aqicn.org/data-platform/token/
};

/* DOM Refs */
const citySelect = document.getElementById("citySelect");
const aqiValueEl = document.getElementById("aqiValue");
const aqiCategoryEl = document.getElementById("aqiCategory");
const pollutantListEl = document.getElementById("pollutantList");
const tempEl = document.getElementById("temp");
const weatherDescEl = document.getElementById("weatherDesc");
const humWindEl = document.getElementById("humWind");
const greenScoreEl = document.getElementById("greenScore");
const alertsEl = document.getElementById("alerts");
const lastUpdatedEl = document.getElementById("lastUpdated");
const comparisonResults = document.getElementById("comparisonResults");
const centerMapBtn = document.getElementById("centerMap");
const toggleStationsBtn = document.getElementById("toggleStations");
const compareBtn = document.getElementById("compareBtn");
const compareCitySelect = document.getElementById("compareCitySelect");
const downloadReportBtn = document.getElementById("downloadReport");
const themeToggle = document.getElementById("themeToggle");

/* Charts */
const aqiTrendCtx = document.getElementById("aqiTrend").getContext("2d");
const pollutantCtx = document.getElementById("pollutantChart").getContext("2d");
let lastPM25Points = [];

const aqiTrendChart = new Chart(aqiTrendCtx, {
  type: "line",
  data: { labels: [], datasets: [{ label: "PM2.5 (µg/m³)", data: [], borderColor: "#00e5ff", fill: false }]},
  options: { responsive: true, scales: { y: { beginAtZero: true } } }
});

const pollutantChart = new Chart(pollutantCtx, {
  type: "bar",
  data: { labels: [], datasets: [{ label: "Concentration", data: [], backgroundColor: "#00c853" }]},
  options: { responsive: true, indexAxis: 'y' }
});

/* Map */
const map = L.map('map').setView([30.3165, 78.0322], 12);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
let stationLayer = L.layerGroup().addTo(map);
let stationsVisible = true;

/* Helpers */
const AQI_CATEGORIES = [
  { max: 50, label: "Good", color: "#4caf50" },
  { max: 100, label: "Moderate", color: "#ffeb3b" },
  { max: 150, label: "Unhealthy-Sensitive", color: "#ff9800" },
  { max: 200, label: "Unhealthy", color: "#f44336" },
  { max: 300, label: "Very Unhealthy", color: "#9c27b0" },
  { max: 500, label: "Hazardous", color: "#6b1e1e" },
];

function pm25ToCategory(pm25) {
  if (!pm25) return { label: "Unknown", color: "#888" };
  for (const c of AQI_CATEGORIES) if (pm25 <= c.max) return c;
  return { label: "Hazardous", color: "#6b1e1e" };
}

function getAQIDescription(pm25) {
  const category = pm25ToCategory(pm25);
  return `${category.label} (${pm25.toFixed(1)} µg/m³)`;
}

/* Fetchers */
async function fetchOpenAQ(city) {
  try {
    const res = await fetch(`https://api.openaq.org/v2/latest?city=${encodeURIComponent(city)}&limit=100`);
    const json = await res.json();
    return json.results || [];
  } catch (e) {
    console.error("OpenAQ API error:", e);
    return [];
  }
}

async function fetchWAQI(city) {
  try {
    if (!CONFIG.WAQI_KEY) return null;
    const res = await fetch(`https://api.waqi.info/feed/${encodeURIComponent(city)}/?token=${CONFIG.WAQI_KEY}`);
    const json = await res.json();
    return json.status === "ok" ? json.data : null;
  } catch (e) {
    console.error("WAQI API error:", e);
    return null;
  }
}

async function fetchWeather(city) {
  try {
    const res = await fetch(
      `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&units=metric&appid=${CONFIG.OPENWEATHER_KEY}`
    );
    const data = await res.json();
    return data.cod === 200 ? data : null;
  } catch (e) {
    console.error("Weather API error:", e);
    return null;
  }
}

/* Update UI */
function updateAQICard(pm25, pollutants) {
  if (pm25 === null || pm25 === undefined) { 
    aqiValueEl.textContent = "--"; 
    aqiCategoryEl.textContent = "No data"; 
    pollutantListEl.textContent = "—"; 
    return; 
  }
  
  aqiValueEl.textContent = pm25.toFixed(1);
  const cat = pm25ToCategory(pm25);
  aqiCategoryEl.textContent = cat.label;
  aqiCategoryEl.style.color = cat.color;

  pollutantListEl.textContent = pollutants.length 
    ? pollutants.map(p => `${p.name.toUpperCase()}: ${p.value.toFixed(1)} µg/m³`).join(" • ")
    : `PM2.5: ${pm25.toFixed(1)} µg/m³`;
}

function updateWeatherCard(data) {
  if (!data) { 
    tempEl.textContent = "--"; 
    weatherDescEl.textContent = "No data";
    humWindEl.textContent = "Humidity: --% • Wind: -- km/h";
    return; 
  }
  
  tempEl.textContent = `${data.main.temp.toFixed(1)}°C`;
  weatherDescEl.textContent = data.weather[0].description;
  humWindEl.textContent = `Humidity: ${data.main.humidity}% • Wind: ${(data.wind.speed * 3.6).toFixed(1)} km/h`;
}

function updateCharts(pm25, pollutants) {
  const t = new Date().toLocaleTimeString();
  lastPM25Points.push({ t, v: pm25 });
  if (lastPM25Points.length > 24) lastPM25Points.shift();
  aqiTrendChart.data.labels = lastPM25Points.map(p => p.t);
  aqiTrendChart.data.datasets[0].data = lastPM25Points.map(p => p.v);
  aqiTrendChart.update();

  if (pollutants && pollutants.length) {
    pollutantChart.data.labels = pollutants.map(p => p.name.toUpperCase());
    pollutantChart.data.datasets[0].data = pollutants.map(p => p.value);
    pollutantChart.update();
  }
}

function computeGreenScore(pm25) {
  const score = Math.max(20, 100 - (pm25 || 50));
  greenScoreEl.textContent = `${score}/100`;
}

function checkAlerts(pm25) {
  const cat = pm25ToCategory(pm25);
  if (cat.label.includes("Unhealthy") || cat.label.includes("Hazardous")) {
    alertsEl.innerHTML = `⚠️ Air Alert: ${cat.label}`;
    alertsEl.style.color = cat.color;
  } else {
    alertsEl.innerHTML = `✅ Air is ${cat.label}`;
    alertsEl.style.color = cat.color;
  }
}

function updateMap(city, pm25) {
  // Clear previous markers
  stationLayer.clearLayers();
  
  // Add a marker for the current city
  let lat, lng;
  
  // Coordinates for major cities
  const cityCoords = {
    "Dehradun": [30.3165, 78.0322],
    "Delhi": [28.7041, 77.1025],
    "Mumbai": [19.0760, 72.8777],
    "Bangalore": [12.9716, 77.5946],
    "Chennai": [13.0827, 80.2707]
  };
  
  if (cityCoords[city]) {
    lat = cityCoords[city][0];
    lng = cityCoords[city][1];
  } else {
    // Default to Dehradun if city not found
    lat = 30.3165;
    lng = 78.0322;
  }
  
  // Set map view to the city
  map.setView([lat, lng], 12);
  
  // Add marker with popup
  const marker = L.marker([lat, lng]).addTo(stationLayer);
  const category = pm25ToCategory(pm25);
  marker.bindPopup(`
    <b>${city}</b><br>
    PM2.5: ${pm25.toFixed(1)} µg/m³<br>
    Air Quality: ${category.label}
  `).openPopup();
}

/* Refresh All */
async function refreshAll(city = "Dehradun") {
  let pm25 = null;
  let pollutants = [];

  // Try OpenAQ first
  const aq = await fetchOpenAQ(city);
  if (aq.length) {
    for (const s of aq) {
      for (const m of (s.measurements || [])) {
        if (m.parameter === "pm25") {
          pm25 = m.value;
          pollutants.push({ name: "pm25", value: m.value });
        } else if (m.parameter === "pm10") {
          pollutants.push({ name: "pm10", value: m.value });
        } else if (m.parameter === "no2") {
          pollutants.push({ name: "no2", value: m.value });
        } else if (m.parameter === "so2") {
          pollutants.push({ name: "so2", value: m.value });
        } else if (m.parameter === "o3") {
          pollutants.push({ name: "o3", value: m.value });
        }
      }
    }
  }

  // If no data, fallback to WAQI
  if (!pm25) {
    const waqi = await fetchWAQI(city);
    if (waqi && waqi.iaqi && waqi.iaqi.pm25) {
      pm25 = waqi.iaqi.pm25.v;
      pollutants.push({ name: "pm25", value: pm25 });
      
      // Add other pollutants if available
      if (waqi.iaqi.pm10) pollutants.push({ name: "pm10", value: waqi.iaqi.pm10.v });
      if (waqi.iaqi.no2) pollutants.push({ name: "no2", value: waqi.iaqi.no2.v });
      if (waqi.iaqi.so2) pollutants.push({ name: "so2", value: waqi.iaqi.so2.v });
      if (waqi.iaqi.o3) pollutants.push({ name: "o3", value: waqi.iaqi.o3.v });
    }
  }

  // If still no data, use a fallback value for demonstration
  if (!pm25) {
    pm25 = 30 + Math.random() * 70; // Random value between 30-100 for demo
    pollutants = [{ name: "pm25", value: pm25 }];
  }

  const weather = await fetchWeather(city);

  updateAQICard(pm25, pollutants);
  updateWeatherCard(weather);
  updateCharts(pm25, pollutants);
  computeGreenScore(pm25);
  checkAlerts(pm25);
  updateMap(city, pm25);

  lastUpdatedEl.textContent = `Last updated: ${new Date().toLocaleString()}`;
}

/* Comparison Function */
async function compareCities() {
  const mainCity = citySelect.value;
  const compareCity = compareCitySelect.value;
  
  if (mainCity === compareCity) {
    comparisonResults.innerHTML = "<p>Please select different cities to compare.</p>";
    return;
  }
  
  comparisonResults.innerHTML = "<p>Loading comparison data...</p>";
  
  // Fetch data for both cities
  const [mainData, compareData] = await Promise.all([
    fetchCityData(mainCity),
    fetchCityData(compareCity)
  ]);
  
  // Display comparison
  comparisonResults.innerHTML = `
    <table class="comparison-table">
      <tr>
        <th>Metric</th>
        <th>${mainCity}</th>
        <th>${compareCity}</th>
      </tr>
      <tr>
        <td>PM2.5</td>
        <td>${mainData.pm25.toFixed(1)} µg/m³</td>
        <td>${compareData.pm25.toFixed(1)} µg/m³</td>
      </tr>
      <tr>
        <td>Air Quality</td>
        <td style="color: ${pm25ToCategory(mainData.pm25).color}">${pm25ToCategory(mainData.pm25).label}</td>
        <td style="color: ${pm25ToCategory(compareData.pm25).color}">${pm25ToCategory(compareData.pm25).label}</td>
      </tr>
      <tr>
        <td>Temperature</td>
        <td>${mainData.temperature}°C</td>
        <td>${compareData.temperature}°C</td>
      </tr>
    </table>
  `;
}

async function fetchCityData(city) {
  let pm25 = null;
  let temperature = "--";
  
  // Try to get PM2.5 data
  const aq = await fetchOpenAQ(city);
  if (aq.length) {
    for (const s of aq) {
      for (const m of (s.measurements || [])) {
        if (m.parameter === "pm25") {
          pm25 = m.value;
          break;
        }
      }
      if (pm25) break;
    }
  }
  
  // If no data, try WAQI
  if (!pm25) {
    const waqi = await fetchWAQI(city);
    if (waqi && waqi.iaqi && waqi.iaqi.pm25) {
      pm25 = waqi.iaqi.pm25.v;
    }
  }
  
  // If still no data, use a fallback value
  if (!pm25) {
    pm25 = 30 + Math.random() * 70; // Random value for demo
  }
  
  // Get temperature data
  const weather = await fetchWeather(city);
  if (weather) {
    temperature = weather.main.temp.toFixed(1);
  }
  
  return { pm25, temperature };
}

/* Download Report */
function downloadReport() {
  const city = citySelect.value;
  const pm25 = aqiValueEl.textContent;
  const aqiCategory = aqiCategoryEl.textContent;
  const temperature = tempEl.textContent;
  const greenScore = greenScoreEl.textContent;
  
  const content = `
    Smart City Dashboard Report
    --------------------------
    City: ${city}
    Date: ${new Date().toLocaleDateString()}
    
    Air Quality:
    - PM2.5: ${pm25} µg/m³
    - Category: ${aqiCategory}
    
    Weather:
    - Temperature: ${temperature}
    
    Green Score: ${greenScore}
  `;
  
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${city}_air_quality_report.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* Theme Toggle */
function toggleTheme() {
  document.body.classList.toggle('light-theme');
  const isLightTheme = document.body.classList.contains('light-theme');
  localStorage.setItem('theme', isLightTheme ? 'light' : 'dark');
}

/* Init */
document.addEventListener("DOMContentLoaded", () => {
  // Set initial theme
  const savedTheme = localStorage.getItem('theme');
  if (savedTheme === 'light') {
    document.body.classList.add('light-theme');
    themeToggle.checked = true;
  }
  
  // Load initial data
  refreshAll("Dehradun");
  
  // Set up event listeners
  citySelect.addEventListener("change", () => refreshAll(citySelect.value));
  centerMapBtn.addEventListener("click", () => {
    const city = citySelect.value;
    refreshAll(city);
  });
  
  toggleStationsBtn.addEventListener("click", () => {
    stationsVisible = !stationsVisible;
    if (stationsVisible) {
      map.addLayer(stationLayer);
      toggleStationsBtn.textContent = "Hide Stations";
    } else {
      map.removeLayer(stationLayer);
      toggleStationsBtn.textContent = "Show Stations";
    }
  });
  
  compareBtn.addEventListener("click", compareCities);
  downloadReportBtn.addEventListener("click", downloadReport);
  themeToggle.addEventListener("change", toggleTheme);
  
  // Set up auto-refresh
  setInterval(() => refreshAll(citySelect.value), 600000);
});