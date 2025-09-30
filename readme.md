Cloudflare Worker Metadata API
This Cloudflare Worker provides a unified interface to fetch comprehensive movie and TV metadata (including images, cast, crew, trailers) from TMDB, OMDB, and TVDB APIs without requiring any database. Perfect for applications needing rich media data with minimal setup.

🚀 Features
Multi-API Integration: Combines TMDB, OMDB, and TVDB data
Image Processing: Automatically generates multiple resolutions for all images
Smart Caching: Reduces API calls and improves performance
Streaming Providers: Access to regional streaming availability
CORS Enabled: Works seamlessly with frontend applications
Zero Database Required: Pure API aggregation without persistence
Comprehensive Metadata: Titles, descriptions, ratings, cast, crew, trailers, and more
🛠️ Setup & Deployment
Prerequisites
A Cloudflare account
API keys for:
TMDB
OMDB
TVDB
Deployment Steps
Create a new Cloudflare Worker:

bash



npm create cloudflare@latest metadata-api -- --template "hello-world"
cd metadata-api
Replace src/index.js with the worker code from the previous response.

Add your API keys as secrets:

bash



wrangler secret put TMDB_API_KEY
wrangler secret put OMDB_API_KEY
wrangler secret put TVDB_API_KEY
Deploy the worker:

bash



npm run deploy
Environment Variables
Add these to your Cloudflare Worker settings under "Settings" → "Variables":



Variable Name	Description	Required
TMDB_API_KEY	TMDB API Key	✅
OMDB_API_KEY	OMDB API Key	✅
TVDB_API_KEY	TVDB API Key	✅
📡 API Endpoints
Metadata Lookup
Fetch comprehensive metadata by title, ID, or URL:

bash



GET /lookup?q=Inception
GET /lookup?id=tt1375666
GET /lookup?url=https://www.imdb.com/title/tt1375666/
Search
Find movies and TV shows:

bash



GET /search?q=The Matrix
GET /search?q=Breaking Bad&expand=seasons
Images
Access optimized images for all supported entities:

bash



# Movies
GET /tmdb/movie/27205/images

# TV Shows
GET /tmdb/tv/1396/images

# People
GET /tmdb/person/6193/images
Streaming Providers
Get regional streaming availability:

bash



GET /providers/top?region=US&limit=50
Configuration
Access TMDB's image sizing configuration:

bash



GET /tmdb/config
🧪 Usage Examples
JavaScript
javascript



// Get metadata for a movie
const movie = await fetch('https://your-worker.dev/lookup?q=Interstellar');
const data = await movie.json();
console.log(data.tmdb.title); // "Interstellar"
console.log(data.omdb.imdbRating); // "8.6"

// Get optimized images
const images = await fetch('https://your-worker.dev/tmdb/movie/157336/images');
const imageData = await images.json();
const posterUrl = imageData.posters[0].urls.medium;
Python
python



import requests

# Search for a TV show
response = requests.get('https://your-worker.dev/search?q=Stranger Things')
data = response.json()
print(data['results'][0]['title'])

# Get streaming providers
response = requests.get('https://your-worker.dev/providers/top?region=GB')
providers = response.json()
for provider in providers['providers'][:5]:
    print(f"{provider['provider_name']} (Priority: {provider['display_priority']})")
cURL
bash



# Get configuration
curl https://your-worker.dev/tmdb/config

# Search with expanded details
curl "https://your-worker.dev/search?q=Game of Thrones&expand=seasons"
⚙️ Response Structure
Successful Responses
json



{
  "ok": true,
  "...": "endpoint_specific_data"
}
Error Responses
json



{
  "ok": false,
  "error": "Descriptive error message"
}
Image Objects
json



{
  "file_path": "/path/to/image.jpg",
  "height": 1500,
  "width": 1000,
  "iso_639_1": "en",
  "vote_average": 5.384,
  "vote_count": 12,
  "urls": {
    "small": "https://.../w154/path/to/image.jpg",
    "medium": "https://.../w500/path/to/image.jpg",
    "large": "https://.../w780/path/to/image.jpg",
    "original": "https://.../original/path/to/image.jpg"
  }
}
🔄 Caching Behavior
To optimize performance and reduce API load:



Data Type	Cache Duration
TMDB Configuration	24 hours
Image URLs	24 hours
Provider Data	24 hours
Search Results	30 minutes
TVDB Authentication	6 hours
⚠️ Rate Limits & Considerations
Uses demo keys if environment variables aren't set (strict limits apply)
TMDB free tier: 50 requests/second
OMDB free tier: 1000 requests/day
TVDB free tier: 100 requests/hour
For production applications, use your own API keys
🤝 Contributing
Contributions welcome! Please:

Fork the repository
Create a feature branch
Make your changes
Submit a pull request
📄 License
MIT License - See LICENSE [blocked] file for details.

🆘 Support
For issues with this worker:

Check browser/console error messages
Verify your API keys are properly configured
Ensure you haven't exceeded rate limits
Open an issue with:
Endpoint being accessed
Parameters used
Complete error response
Built with ❤️ using Cloudflare Workers
