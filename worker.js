// worker.js - Combined API Metadata Service (No Database)
// Features: TMDb Images + Providers + OMDb + TVDB (No database storage)

/* ========== API Keys Configuration ========== */
const DEFAULT_API_KEYS = {
  OMDB: "7600", //use self api
  TMDB: "1699",  //use self api
  TVDB: "44f9"  //use self api
};

/* ========== Base URLs Configuration ========== */
const API_ENDPOINTS = {
  TMDB: "https://api.themoviedb.org/3",
  OMDB: "https://www.omdbapi.com/",
  TVDB: "https://api4.thetvdb.com/v4"
};

/* ========== Cache Configuration ========== */
const CACHE_CONFIG = {
  TMDB_CONFIG: { ttl: 24 * 60 * 60 * 1000 }, // 24 hours
  TMDB_PROVIDERS: { ttl: 24 * 60 * 60 * 1000 }, // 24 hours
  TVDB_TOKEN: { ttl: 6 * 60 * 60 * 1000 }, // 6 hours
  SEARCH_RESULTS: { ttl: 30 * 60 * 1000 }, // 30 minutes
  IMAGE_URLS: { ttl: 24 * 60 * 60 * 1000 } // 24 hours
};

/* ========== Request Limits ========== */
const REQUEST_LIMITS = {
  MAX_POSTERS: 50,
  MAX_BACKDROPS: 50,
  MAX_LOGOS: 30,
  MAX_STILLS: 50,
  MAX_PROFILES: 50,
  MAX_TV_ITEMS_EXPAND: 5,
  MAX_SEASONS_PER_SHOW: 3,
  MAX_EPISODES_FETCH: 24
};

/* ========== CORS Headers ========== */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "public, max-age=300" // 5 minutes default cache
};

/* ========== Runtime Caches ========== */
class ApiCache {
  constructor() {
    this.storage = new Map();
  }

  get(key) {
    const item = this.storage.get(key);
    if (!item) return null;
    
    if (Date.now() > item.expiresAt) {
      this.storage.delete(key);
      return null;
    }
    
    return item.value;
  }

  set(key, value, ttl) {
    this.storage.set(key, {
      value,
      expiresAt: Date.now() + ttl
    });
  }

  clear() {
    this.storage.clear();
  }
}

// Initialize global cache
const GLOBAL_CACHE = new ApiCache();

/* ========== Response Helpers ========== */
const jsonResponse = (data, status = 200, headers = {}) => 
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...headers
    }
  });

const errorResponse = (message, status = 500) => 
  jsonResponse({ ok: false, error: message }, status);

const successResponse = (data, status = 200) => 
  jsonResponse({ ok: true, ...data }, status);

/* ========== Utility Functions ========== */
const safeJsonParse = async (response) => {
  try {
    return await response.json();
  } catch (err) {
    try {
      const text = await response.text();
      return text || null;
    } catch {
      return null;
    }
  }
};

const chooseOptimalSize = (sizes = [], preferred = "w500") => {
  if (!Array.isArray(sizes) || sizes.length === 0) return "original";
  if (sizes.includes(preferred)) return preferred;
  
  // Try to find closest larger size if preferred not available
  const sortedSizes = sizes
    .filter(s => s !== "original")
    .sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, '')) || 0;
      const numB = parseInt(b.replace(/\D/g, '')) || 0;
      return numA - numB;
    });
  
  const preferredNum = parseInt(preferred.replace(/\D/g, '')) || 0;
  const optimal = sortedSizes.find(size => {
    const sizeNum = parseInt(size.replace(/\D/g, '')) || 0;
    return sizeNum >= preferredNum;
  }) || sortedSizes[sortedSizes.length - 1];
  
  return optimal || "original";
};

const formatExternalId = (source, id) => {
  if (!id) return null;
  switch(source.toLowerCase()) {
    case 'imdb':
      return id.startsWith('tt') ? id : `tt${id}`;
    default:
      return id;
  }
};

/* ========== API Clients ========== */
class TmdbClient {
  constructor(apiKey, baseUrl = API_ENDPOINTS.TMDB) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async request(path, params = {}) {
    if (!this.apiKey) {
      return { ok: false, status: 401, body: { status_message: "Missing TMDB key" } };
    }

    const url = new URL(`${this.baseUrl}${path}`);
    url.searchParams.set("api_key", this.apiKey);
    
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, value);
      }
    }

    try {
      const response = await fetch(url.toString(), {
        headers: { "Accept": "application/json" }
      });
      const body = await safeJsonParse(response);
      return { ok: response.ok, status: response.status, body };
    } catch (error) {
      return { ok: false, status: 500, body: { status_message: error.message } };
    }
  }

  async getConfig() {
    const cacheKey = `tmdb_config_${this.apiKey}`;
    let config = GLOBAL_CACHE.get(cacheKey);
    
    if (!config) {
      const response = await this.request("/configuration");
      if (!response.ok) {
        throw new Error(`TMDb config failed: ${response.status}`);
      }
      
      config = response.body.images || response.body;
      GLOBAL_CACHE.set(cacheKey, config, CACHE_CONFIG.TMDB_CONFIG.ttl);
    }
    
    return config;
  }

  async buildImageUrl(filePath, imageType = "poster", preferredSize = "w500") {
    if (!filePath) return null;
    
    const cacheKey = `image_url_${filePath}_${imageType}_${preferredSize}_${this.apiKey}`;
    let url = GLOBAL_CACHE.get(cacheKey);
    
    if (!url) {
      const config = await this.getConfig();
      const baseUrl = config?.secure_base_url || config?.base_url;
      if (!baseUrl) return null;

      let sizes;
      switch (imageType) {
        case "backdrop": sizes = config.backdrop_sizes; break;
        case "logo": sizes = config.logo_sizes; break;
        case "profile": sizes = config.profile_sizes; break;
        case "still": sizes = config.still_sizes; break;
        default: sizes = config.poster_sizes;
      }

      const size = chooseOptimalSize(sizes, preferredSize);
      url = `${baseUrl}${size}${filePath}`;
      GLOBAL_CACHE.set(cacheKey, url, CACHE_CONFIG.IMAGE_URLS.ttl);
    }
    
    return url;
  }
}

class OmdbClient {
  constructor(apiKey, baseUrl = API_ENDPOINTS.OMDB) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async request(params = {}) {
    if (!this.apiKey) {
      return { ok: false, status: 401, body: { Error: "Missing OMDb key" } };
    }

    const url = new URL(this.baseUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, value);
      }
    }
    url.searchParams.set("apikey", this.apiKey);

    try {
      const response = await fetch(url.toString());
      const body = await safeJsonParse(response);
      return { ok: response.ok, status: response.status, body };
    } catch (error) {
      return { ok: false, status: 500, body: { Error: error.message } };
    }
  }
}

class TvdbClient {
  constructor(apiKey, baseUrl = API_ENDPOINTS.TVDB) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.token = null;
    this.tokenExpiry = 0;
  }

  async authenticate() {
    const now = Date.now();
    if (this.token && now < this.tokenExpiry) {
      return this.token;
    }

    if (!this.apiKey) return null;

    try {
      const response = await fetch(`${this.baseUrl}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apikey: this.apiKey })
      });

      const body = await safeJsonParse(response);
      if (response.ok && body?.data?.token) {
        this.token = body.data.token;
        this.tokenExpiry = now + CACHE_CONFIG.TVDB_TOKEN.ttl;
        return this.token;
      }
    } catch (error) {
      console.error("TVDB authentication failed:", error);
    }

    return null;
  }

  async request(path, params = {}) {
    const token = await this.authenticate();
    if (!token) {
      return { ok: false, status: 401, body: { Error: "TVDB authentication failed" } };
    }

    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, value);
      }
    }

    try {
      const response = await fetch(url.toString(), {
        headers: { 
          "Authorization": `Bearer ${token}`,
          "Accept": "application/json"
        }
      });

      const body = await safeJsonParse(response);
      return { ok: response.ok, status: response.status, body };
    } catch (error) {
      return { ok: false, status: 500, body: { Error: error.message } };
    }
  }
}

/* ========== Image Processing ========== */
class ImageProcessor {
  static async enrichImageList(images, client, imageType) {
    return Promise.all(
      images.map(async (img) => ({
        ...img,
        urls: {
          small: await client.buildImageUrl(img.file_path, imageType, imageType === "poster" ? "w92" : "w300"),
          medium: await client.buildImageUrl(img.file_path, imageType, imageType === "poster" ? "w500" : "w780"),
          large: await client.buildImageUrl(img.file_path, imageType, imageType === "poster" ? "w780" : "w1280"),
          original: await client.buildImageUrl(img.file_path, imageType, "original")
        }
      }))
    );
  }
}

/* ========== Service Handlers ========== */
class ImageServiceHandler {
  constructor(tmdbClient) {
    this.tmdb = tmdbClient;
  }

  async getMovieImages(movieId) {
    const response = await this.tmdb.request(`/movie/${encodeURIComponent(movieId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    const posters = response.body.posters?.slice(0, REQUEST_LIMITS.MAX_POSTERS) || [];
    const backdrops = response.body.backdrops?.slice(0, REQUEST_LIMITS.MAX_BACKDROPS) || [];
    const logos = response.body.logos?.slice(0, REQUEST_LIMITS.MAX_LOGOS) || [];

    return {
      ok: true,
      images: config,
      posters: await ImageProcessor.enrichImageList(posters, this.tmdb, "poster"),
      backdrops: await ImageProcessor.enrichImageList(backdrops, this.tmdb, "backdrop"),
      logos: await ImageProcessor.enrichImageList(logos, this.tmdb, "logo")
    };
  }

  async getTvImages(tvId) {
    const response = await this.tmdb.request(`/tv/${encodeURIComponent(tvId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      posters: response.body.posters?.slice(0, REQUEST_LIMITS.MAX_POSTERS) || [],
      backdrops: response.body.backdrops?.slice(0, REQUEST_LIMITS.MAX_BACKDROPS) || [],
      logos: response.body.logos?.slice(0, REQUEST_LIMITS.MAX_LOGOS) || []
    };
  }

  async getTvSeasonImages(tvId, seasonNumber) {
    const response = await this.tmdb.request(
      `/tv/${encodeURIComponent(tvId)}/season/${encodeURIComponent(seasonNumber)}/images`
    );

    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      posters: response.body.posters?.slice(0, REQUEST_LIMITS.MAX_POSTERS) || []
    };
  }

  async getTvEpisodeImages(tvId, seasonNumber, episodeNumber) {
    const path = `/tv/${encodeURIComponent(tvId)}/season/${encodeURIComponent(seasonNumber)}/episode/${encodeURIComponent(episodeNumber)}/images`;
    const response = await this.tmdb.request(path);

    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      stills: response.body.stills?.slice(0, REQUEST_LIMITS.MAX_STILLS) || []
    };
  }

  async getPersonImages(personId) {
    const response = await this.tmdb.request(`/person/${encodeURIComponent(personId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      profiles: response.body.profiles?.slice(0, REQUEST_LIMITS.MAX_PROFILES) || []
    };
  }

  async getCompanyImages(companyId) {
    const response = await this.tmdb.request(`/company/${encodeURIComponent(companyId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      logos: response.body.logos?.slice(0, REQUEST_LIMITS.MAX_LOGOS) || []
    };
  }

  async getNetworkImages(networkId) {
    const response = await this.tmdb.request(`/network/${encodeURIComponent(networkId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      logos: response.body.logos?.slice(0, REQUEST_LIMITS.MAX_LOGOS) || []
    };
  }

  async getCollectionImages(collectionId) {
    const response = await this.tmdb.request(`/collection/${encodeURIComponent(collectionId)}/images`);
    if (!response.ok) {
      return { ok: false, tmdb_error: response.body };
    }

    const config = await this.tmdb.getConfig();
    return {
      ok: true,
      images: config,
      posters: response.body.posters?.slice(0, REQUEST_LIMITS.MAX_POSTERS) || [],
      backdrops: response.body.backdrops?.slice(0, REQUEST_LIMITS.MAX_BACKDROPS) || []
    };
  }
}

class ProviderServiceHandler {
  constructor(tmdbClient) {
    this.tmdb = tmdbClient;
    this.cacheKey = "providers_top";
  }

  async getTopProviders(limit = 50, region = "US") {
    const cacheKey = `${this.cacheKey}_${limit}_${region}_${this.tmdb.apiKey}`;
    let providers = GLOBAL_CACHE.get(cacheKey);

    if (!providers) {
      const [movieResponse, tvResponse] = await Promise.all([
        this.tmdb.request("/watch/providers/movie", { language: "en-US", watch_region: region }),
        this.tmdb.request("/watch/providers/tv", { language: "en-US", watch_region: region })
      ]);

      if (!movieResponse.ok || !tvResponse.ok) {
        return [];
      }

      const movieProviders = movieResponse.body?.results || [];
      const tvProviders = tvResponse.body?.results || [];

      // Merge and deduplicate providers
      const providerMap = new Map();
      [...movieProviders, ...tvProviders].forEach(provider => {
        if (provider?.provider_id) {
          providerMap.set(provider.provider_id, provider);
        }
      });

      // Build enhanced provider objects with logos
      const config = await this.tmdb.getConfig();
      const logoBase = config?.secure_base_url || config?.base_url || "https://image.tmdb.org/t/p/";
      const logoSize = chooseOptimalSize(config.logo_sizes || [], "w92");

      providers = Array.from(providerMap.values()).map(provider => ({
        provider_id: provider.provider_id,
        provider_name: provider.provider_name,
        display_priority: provider.display_priority || 0,
        logo_path: provider.logo_path,
        logo_urls: provider.logo_path ? {
          small: `${logoBase}${logoSize}${provider.logo_path}`,
          original: `${logoBase}original${provider.logo_path}`
        } : null
      })).sort((a, b) => a.display_priority - b.display_priority);

      GLOBAL_CACHE.set(cacheKey, providers, CACHE_CONFIG.TMDB_PROVIDERS.ttl);
    }

    return providers.slice(0, limit);
  }
}

class SearchServiceHandler {
  constructor(tmdbClient) {
    this.tmdb = tmdbClient;
  }

  async search(query, expand = "", page = 1) {
    if (!query) {
      throw new Error("Missing search query");
    }

    const cacheKey = `search_${query}_${expand}_${page}_${this.tmdb.apiKey}`;
    let results = GLOBAL_CACHE.get(cacheKey);

    if (!results) {
      const response = await this.tmdb.request("/search/multi", {
        query,
        language: "en-US",
        page
      });

      if (!response.ok) {
        throw new Error(`Search failed: ${response.status}`);
      }

      results = response.body.results?.map(item => ({
        id: item.id,
        media_type: item.media_type,
        title: item.title || item.name || null,
        overview: item.overview || null,
        poster_path: item.poster_path || item.profile_path || null,
        backdrop_path: item.backdrop_path || null,
        release_date: item.release_date || item.first_air_date || null,
        popularity: item.popularity || 0,
        vote_average: item.vote_average || 0,
        vote_count: item.vote_count || 0
      })) || [];

      // Expand season/episode details if requested
      if (expand === "seasons") {
        const tvItems = results
          .filter(item => item.media_type === "tv")
          .slice(0, REQUEST_LIMITS.MAX_TV_ITEMS_EXPAND);

        await Promise.all(
          tvItems.map(async tvItem => {
            try {
              const details = await this.tmdb.request(`/tv/${tvItem.id}`, {
                language: "en-US",
                append_to_response: "seasons"
              });

              if (details.ok && details.body?.seasons) {
                tvItem.seasons = details.body.seasons
                  .filter(season => season.season_number >= 0) // Exclude specials unless needed
                  .slice(0, REQUEST_LIMITS.MAX_SEASONS_PER_SHOW)
                  .map(season => ({
                    season_number: season.season_number,
                    name: season.name,
                    episode_count: season.episode_count,
                    air_date: season.air_date,
                    overview: season.overview
                  }));

                // Fetch episodes for small seasons
                await Promise.all(
                  tvItem.seasons
                    .filter(season => season.episode_count <= REQUEST_LIMITS.MAX_EPISODES_FETCH)
                    .map(async season => {
                      try {
                        const episodesRes = await this.tmdb.request(
                          `/tv/${tvItem.id}/season/${season.season_number}`,
                          { language: "en-US" }
                        );

                        if (episodesRes.ok && episodesRes.body?.episodes) {
                          season.episodes = episodesRes.body.episodes.map(ep => ({
                            episode_number: ep.episode_number,
                            name: ep.name,
                            air_date: ep.air_date,
                            overview: ep.overview,
                            runtime: ep.runtime
                          }));
                        }
                      } catch (err) {
                        console.warn("Failed to fetch episodes:", err);
                      }
                    })
                );
              }
            } catch (err) {
              console.warn("Failed to expand TV show:", err);
            }
          })
        );
      }

      GLOBAL_CACHE.set(cacheKey, results, CACHE_CONFIG.SEARCH_RESULTS.ttl);
    }

    return {
      ok: true,
      query,
      page,
      total_results: results.length,
      results
    };
  }
}

class MetadataServiceHandler {
  constructor(tmdbClient, omdbClient, tvdbClient) {
    this.tmdb = tmdbClient;
    this.omdb = omdbClient;
    this.tvdb = tvdbClient;
  }

  extractIdentifiers(input) {
    if (!input) return {};

    const patterns = {
      tmdb: /themoviedb\.org\/(tv|movie)\/(\d+)/i,
      imdb: /imdb\.com\/title\/(tt\d+)/i
    };

    const tmMatch = input.match(patterns.tmdb);
    const imdbMatch = input.match(patterns.imdb);

    if (tmMatch) {
      return {
        tmdb_type: tmMatch[1].toLowerCase(),
        tmdb_id: tmMatch[2]
      };
    }

    if (imdbMatch) {
      return { imdb_id: imdbMatch[1] };
    }

    // Handle direct IDs
    if (input.startsWith("tt")) {
      return { imdb_id: input };
    }

    if (/^\d+$/.test(input)) {
      return { tmdb_id: input };
    }

    return {};
  }

  async lookup(options = {}) {
    const {
      url: urlParam,
      id: idParam,
      q: queryParam,
      expand = ""
    } = options;

    let identifiers = {};
    let title = queryParam;

    // Extract identifiers from various sources
    if (urlParam) {
      identifiers = { ...identifiers, ...this.extractIdentifiers(urlParam) };
    }

    if (idParam) {
      identifiers = { ...identifiers, ...this.extractIdentifiers(idParam) };
    }

    // Fetch data from different services concurrently where possible
    const [omdbData, tmdbData, tvdbData] = await Promise.allSettled([
      this.fetchOmdbData(identifiers, title),
      this.fetchTmdbData(identifiers, title),
      this.fetchTvdbData(identifiers, title)
    ]);

    return {
      ok: true,
      query: queryParam || idParam || urlParam || null,
      omdb: omdbData.status === "fulfilled" ? omdbData.value : null,
      tmdb: tmdbData.status === "fulfilled" ? tmdbData.value : null,
      tvdb: tvdbData.status === "fulfilled" ? tvdbData.value : null
    };
  }

  async fetchOmdbData(identifiers, title) {
    if (!this.omdb.apiKey) return null;

    let omdb = null;
    if (identifiers.imdb_id) {
      const response = await this.omdb.request({ i: identifiers.imdb_id, plot: "short" });
      if (response.ok && response.body?.Response !== "False") {
        omdb = response.body;
      }
    } else if (title) {
      const response = await this.omdb.request({ t: title, plot: "short" });
      if (response.ok && response.body?.Response !== "False") {
        omdb = response.body;
        // Update IMDb ID if found
        if (!identifiers.imdb_id && omdb.imdbID) {
          identifiers.imdb_id = omdb.imdbID;
        }
      }
    }

    if (omdb) {
      return {
        imdbID: omdb.imdbID || null,
        title: omdb.Title || null,
        year: omdb.Year || null,
        rated: omdb.Rated || null,
        released: omdb.Released || null,
        runtime: omdb.Runtime || null,
        genre: omdb.Genre || null,
        director: omdb.Director || null,
        writer: omdb.Writer || null,
        actors: omdb.Actors || null,
        plot: omdb.Plot || null,
        language: omdb.Language || null,
        country: omdb.Country || null,
        awards: omdb.Awards || null,
        poster: omdb.Poster && omdb.Poster !== "N/A" ? omdb.Poster : null,
        ratings: omdb.Ratings || [],
        metascore: omdb.Metascore || null,
        imdbRating: omdb.imdbRating || null,
        imdbVotes: omdb.imdbVotes || null,
        type: omdb.Type || null,
        dvd: omdb.DVD || null,
        boxOffice: omdb.BoxOffice || null,
        production: omdb.Production || null,
        website: omdb.Website || null
      };
    }

    return null;
  }

  async fetchTmdbData(identifiers, title) {
    if (!this.tmdb.apiKey) return null;

    let tmdb = null;
    const appendFields = [
      "images", 
      "external_ids", 
      "credits", 
      "videos", 
      "recommendations",
      "similar",
      "reviews"
    ].join(",");

    if (identifiers.tmdb_id) {
      // Try TV first, then movie
      let response = await this.tmdb.request(
        `/tv/${identifiers.tmdb_id}`, 
        { append_to_response: appendFields }
      );
      
      if (!response.ok) {
        response = await this.tmdb.request(
          `/movie/${identifiers.tmdb_id}`, 
          { append_to_response: appendFields }
        );
      }
      
      if (response.ok) {
        tmdb = response.body;
      }
    } else if (identifiers.imdb_id) {
      const findResponse = await this.tmdb.request(
        `/find/${encodeURIComponent(identifiers.imdb_id)}`, 
        { external_source: "imdb_id" }
      );

      if (findResponse.ok) {
        const movieResults = findResponse.body?.movie_results || [];
        const tvResults = findResponse.body?.tv_results || [];
        const item = movieResults[0] || tvResults[0];

        if (item?.id && item?.media_type) {
          const detailsResponse = await this.tmdb.request(
            `/${item.media_type}/${item.id}`,
            { append_to_response: appendFields }
          );

          if (detailsResponse.ok) {
            tmdb = detailsResponse.body;
          }
        }
      }
    } else if (title) {
      const searchResponse = await this.tmdb.request("/search/multi", {
        query: title,
        language: "en-US",
        page: 1
      });

      if (searchResponse.ok && searchResponse.body?.results?.length) {
        const first = searchResponse.body.results[0];
        const detailsResponse = await this.tmdb.request(
          `/${first.media_type}/${first.id}`,
          { append_to_response: appendFields }
        );

        if (detailsResponse.ok) {
          tmdb = detailsResponse.body;
        }
      }
    }

    if (tmdb) {
      const config = await this.tmdb.getConfig();
      const baseImageUrl = config?.secure_base_url || config?.base_url || "";

      return {
        tmdb_id: tmdb.id || null,
        imdb_id: tmdb.imdb_id || tmdb.external_ids?.imdb_id || null,
        title: tmdb.title || tmdb.name || null,
        original_title: tmdb.original_title || tmdb.original_name || null,
        tagline: tmdb.tagline || null,
        overview: tmdb.overview || null,
        homepage: tmdb.homepage || null,
        year: (tmdb.release_date || tmdb.first_air_date || "")?.split("-")?.[0] || null,
        release_date: tmdb.release_date || tmdb.first_air_date || null,
        runtime: tmdb.runtime || null,
        budget: tmdb.budget || null,
        revenue: tmdb.revenue || null,
        status: tmdb.status || null,
        type: tmdb.media_type || (tmdb?.number_of_seasons ? "tv" : "movie"),
        genres: tmdb.genres?.map(g => g.name) || [],
        spoken_languages: tmdb.spoken_languages?.map(l => l.name) || [],
        production_companies: tmdb.production_companies?.map(c => ({
          id: c.id,
          name: c.name,
          origin_country: c.origin_country
        })) || [],
        production_countries: tmdb.production_countries?.map(c => c.name) || [],
        networks: tmdb.networks?.map(n => ({
          id: n.id,
          name: n.name,
          origin_country: n.origin_country
        })) || [],
        number_of_episodes: tmdb.number_of_episodes || null,
        number_of_seasons: tmdb.number_of_seasons || null,
        seasons: tmdb.seasons?.map(s => ({
          season_number: s.season_number,
          name: s.name,
          episode_count: s.episode_count,
          air_date: s.air_date,
          poster_path: s.poster_path ? `${baseImageUrl}w500${s.poster_path}` : null
        })) || [],
        credits: tmdb.credits || null,
        videos: tmdb.videos || null,
        recommendations: tmdb.recommendations?.results?.slice(0, 10) || [],
        similar: tmdb.similar?.results?.slice(0, 10) || [],
        reviews: tmdb.reviews?.results?.slice(0, 5) || [],
        external_ids: tmdb.external_ids || null,
        posters: (tmdb.images?.posters || []).slice(0, REQUEST_LIMITS.MAX_POSTERS).map(p => ({
          ...p,
          urls: {
            small: `${baseImageUrl}w154${p.file_path}`,
            medium: `${baseImageUrl}w500${p.file_path}`,
            large: `${baseImageUrl}w780${p.file_path}`,
            original: `${baseImageUrl}original${p.file_path}`
          }
        })) || [],
        backdrops: (tmdb.images?.backdrops || []).slice(0, REQUEST_LIMITS.MAX_BACKDROPS).map(b => ({
          ...b,
          urls: {
            small: `${baseImageUrl}w300${b.file_path}`,
            medium: `${baseImageUrl}w780${b.file_path}`,
            large: `${baseImageUrl}w1280${b.file_path}`,
            original: `${baseImageUrl}original${b.file_path}`
          }
        })) || [],
        images_config: config || null
      };
    }

    return null;
  }

  async fetchTvdbData(identifiers, title) {
    if (!this.tvdb.apiKey) return null;

    let tvdb = null;

    if (identifiers.imdb_id) {
      const response = await this.tvdb.request(`/search/remoteid/${encodeURIComponent(identifiers.imdb_id)}`);
      if (response.ok && response.body?.data?.length) {
        tvdb = response.body.data[0];
      }
    }

    // Fallback to title search
    if (!tvdb && title) {
      const response = await this.tvdb.request(`/search?query=${encodeURIComponent(title)}`);
      if (response.ok && response.body?.data?.length) {
        tvdb = response.body.data[0];
      }
    }

    if (tvdb) {
      return {
        id: tvdb.id || null,
        name: tvdb.name || tvdb.seriesName || null,
        slug: tvdb.slug || null,
        image: tvdb.image || null,
        artwork: tvdb.artwork || null,
        overview: tvdb.overview || null,
        first_air_time: tvdb.firstAired || null,
        last_air_time: tvdb.lastAired || null,
        next_air_time: tvdb.nextAired || null,
        status: tvdb.status || null,
        runtime: tvdb.runtime || null,
        average_runtime: tvdb.averageRuntime || null,
        rating: tvdb.rating || null,
        genres: tvdb.genres || [],
        original_language: tvdb.originalLanguage || null,
        aliases: tvdb.aliases || [],
        is_locked: tvdb.isLocked || false,
        raw: tvdb
      };
    }

    return null;
  }
}

/* ========== Main Handler ========== */
export default {
  async fetch(request, env, ctx) {
    // Handle preflight requests
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    // Get API keys from environment or fallbacks
    const TMDB_API_KEY = env?.TMDB_API_KEY || DEFAULT_API_KEYS.TMDB;
    const OMDB_API_KEY = env?.OMDB_API_KEY || DEFAULT_API_KEYS.OMDB;
    const TVDB_API_KEY = env?.TVDB_API_KEY || DEFAULT_API_KEYS.TVDB;

    // Initialize clients
    const tmdbClient = new TmdbClient(TMDB_API_KEY);
    const omdbClient = new OmdbClient(OMDB_API_KEY);
    const tvdbClient = new TvdbClient(TVDB_API_KEY);

    try {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/+|\/+$/g, "");
      const segments = path ? path.split("/") : [];

      // Root endpoint
      if (segments.length === 0) {
        return successResponse({
          service: "TMDb/OMDb/TVDB Metadata Worker (No Database)",
          version: "3.0",
          endpoints: {
            images: [
              "GET /tmdb/config",
              "GET /tmdb/movie/{id}/images",
              "GET /tmdb/tv/{id}/images",
              "GET /tmdb/tv/{id}/season/{season}/images",
              "GET /tmdb/tv/{id}/season/{season}/episode/{episode}/images",
              "GET /tmdb/person/{id}/images",
              "GET /tmdb/company/{id}/images",
              "GET /tmdb/network/{id}/images",
              "GET /tmdb/collection/{id}/images"
            ],
            providers: [
              "GET /providers/top?limit=50&region=US"
            ],
            search: [
              "GET /search?q={query}&expand=seasons&page=1"
            ],
            metadata: [
              "GET /lookup?url={url}",
              "GET /lookup?id={id}",
              "GET /lookup?q={title}"
            ]
          },
          documentation: "https://github.com/your-repo/docs"
        });
      }

      // Route handling
      if (segments[0] === "tmdb") {
        const imageHandler = new ImageServiceHandler(tmdbClient);

        // Configuration endpoint
        if (segments[1] === "config") {
          try {
            const config = await tmdbClient.getConfig();
            return successResponse({ images: config });
          } catch (error) {
            return errorResponse(error.message, 500);
          }
        }

        // Movie images
        if (segments[1] === "movie" && segments[3] === "images") {
          const movieId = segments[2];
          if (!movieId) return errorResponse("Missing movie ID", 400);
          
          const result = await imageHandler.getMovieImages(movieId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch movie images", 502);
        }

        // TV images
        if (segments[1] === "tv" && segments[3] === "images" && segments.length === 4) {
          const tvId = segments[2];
          if (!tvId) return errorResponse("Missing TV ID", 400);
          
          const result = await imageHandler.getTvImages(tvId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch TV images", 502);
        }

        // TV season images
        if (segments[1] === "tv" && segments[3] === "season" && segments[5] === "images") {
          const [tvId, seasonNumber] = [segments[2], segments[4]];
          if (!tvId || !seasonNumber) return errorResponse("Missing TV ID or season number", 400);
          
          const result = await imageHandler.getTvSeasonImages(tvId, seasonNumber);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch season images", 502);
        }

        // TV episode images
        if (
          segments[1] === "tv" && 
          segments[3] === "season" && 
          segments[5] === "episode" && 
          segments[7] === "images"
        ) {
          const [tvId, seasonNumber, episodeNumber] = [segments[2], segments[4], segments[6]];
          if (!tvId || !seasonNumber || !episodeNumber) {
            return errorResponse("Missing TV ID, season number, or episode number", 400);
          }
          
          const result = await imageHandler.getTvEpisodeImages(tvId, seasonNumber, episodeNumber);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch episode images", 502);
        }

        // Person images
        if (segments[1] === "person" && segments[3] === "images") {
          const personId = segments[2];
          if (!personId) return errorResponse("Missing person ID", 400);
          
          const result = await imageHandler.getPersonImages(personId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch person images", 502);
        }

        // Company images
        if (segments[1] === "company" && segments[3] === "images") {
          const companyId = segments[2];
          if (!companyId) return errorResponse("Missing company ID", 400);
          
          const result = await imageHandler.getCompanyImages(companyId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch company images", 502);
        }

        // Network images
        if (segments[1] === "network" && segments[3] === "images") {
          const networkId = segments[2];
          if (!networkId) return errorResponse("Missing network ID", 400);
          
          const result = await imageHandler.getNetworkImages(networkId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch network images", 502);
        }

        // Collection images
        if (segments[1] === "collection" && segments[3] === "images") {
          const collectionId = segments[2];
          if (!collectionId) return errorResponse("Missing collection ID", 400);
          
          const result = await imageHandler.getCollectionImages(collectionId);
          return result.ok 
            ? successResponse(result) 
            : errorResponse(result.tmdb_error?.status_message || "Failed to fetch collection images", 502);
        }

        return errorResponse("Unknown TMDB endpoint", 404);
      }

      // Providers endpoint
      if (segments[0] === "providers" && segments[1] === "top") {
        const providerHandler = new ProviderServiceHandler(tmdbClient);
        const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 100);
        const region = url.searchParams.get("region") || "US";
        
        const providers = await providerHandler.getTopProviders(limit, region);
        return successResponse({ region, providers });
      }

      // Search endpoint
      if (segments[0] === "search") {
        const searchHandler = new SearchServiceHandler(tmdbClient);
        const query = url.searchParams.get("q") || url.searchParams.get("query");
        const expand = url.searchParams.get("expand") || "";
        const page = Math.max(1, Math.min(100, Number(url.searchParams.get("page")) || 1));
        
        if (!query) return errorResponse("Missing search query", 400);
        
        try {
          const result = await searchHandler.search(query, expand, page);
          return successResponse(result);
        } catch (error) {
          return errorResponse(error.message, 500);
        }
      }

      // Lookup endpoint (combined lookup from all APIs)
      if (segments[0] === "lookup") {
        const metadataHandler = new MetadataServiceHandler(tmdbClient, omdbClient, tvdbClient);
        
        const params = {
          url: url.searchParams.get("url"),
          id: url.searchParams.get("id"),
          q: url.searchParams.get("q") || url.searchParams.get("query"),
          expand: url.searchParams.get("expand") || ""
        };
        
        try {
          const result = await metadataHandler.lookup(params);
          return successResponse(result);
        } catch (error) {
          return errorResponse(error.message, 500);
        }
      }

      return errorResponse("Endpoint not found", 404);
    } catch (error) {
      console.error("Unhandled error:", error);
      return errorResponse(error.message || "Internal server error", 500);
    }
  }
};
