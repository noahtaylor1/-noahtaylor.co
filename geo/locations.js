/* Street View locations for "Where Am I".
 *
 * 312 places in 76 named locales. Two sources, both deliberate:
 *
 *  - 38 were loaded in a browser and judged by eye. These came first and are
 *    why the rest are sampled the way they are: hand-picked city-center
 *    coordinates kept snapping to INDOOR shop panoramas (Toronto, Sydney CBD,
 *    Singapore Marina, Seoul City Hall), and coordinates a few meters off the
 *    pavement returned no imagery at all (Glencoe, Windhoek, Cairo).
 *
 *  - 274 are nodes belonging to an OpenStreetMap `highway` way, i.e. points
 *    that sit ON a road surface the survey car drove. That removes both
 *    failure modes at the source rather than filtering for them afterwards:
 *    a random 12-point sample of these rendered 12 usable outdoor streets,
 *    against roughly 6 in 10 for random points inside the same city boxes.
 *
 * Sampled, not exhaustively verified, so a rare entry may still come back
 * without imagery -- the game has a "Swap place" control for that.
 *
 * No heading is stored. The game rolls one per round, so a place that comes
 * back after the pool resets opens facing somewhere new.
 */
window.LOCATIONS = [
  // Paris, France
  { name: "Paris, France",                   lat:  48.869800, lng:    2.307800 },
  { name: "Paris, France",                   lat:  48.864437, lng:    2.330140 },
  { name: "Paris, France",                   lat:  48.870898, lng:    2.334482 },
  { name: "Paris, France",                   lat:  48.862829, lng:    2.335131 },
  { name: "Paris, France",                   lat:  48.868178, lng:    2.335099 },
  { name: "Paris, France",                   lat:  48.861294, lng:    2.330307 },
  { name: "Paris, France",                   lat:  48.869253, lng:    2.324379 },
  // Amsterdam, Netherlands
  { name: "Amsterdam, Netherlands",          lat:  52.370200, lng:    4.895200 },
  { name: "Amsterdam, Netherlands",          lat:  52.376924, lng:    4.898601 },
  { name: "Amsterdam, Netherlands",          lat:  52.370277, lng:    4.886751 },
  { name: "Amsterdam, Netherlands",          lat:  52.379116, lng:    4.891617 },
  { name: "Amsterdam, Netherlands",          lat:  52.373324, lng:    4.893485 },
  { name: "Amsterdam, Netherlands",          lat:  52.366907, lng:    4.893410 },
  // Rome, Italy
  { name: "Rome, Italy",                     lat:  41.892500, lng:   12.485300 },
  { name: "Rome, Italy",                     lat:  41.895693, lng:   12.493573 },
  { name: "Rome, Italy",                     lat:  41.892084, lng:   12.494455 },
  { name: "Rome, Italy",                     lat:  41.894555, lng:   12.490818 },
  { name: "Rome, Italy",                     lat:  41.902459, lng:   12.487286 },
  { name: "Rome, Italy",                     lat:  41.902599, lng:   12.482408 },
  // Lisbon, Portugal
  { name: "Lisbon, Portugal",                lat:  38.713900, lng:   -9.139400 },
  { name: "Lisbon, Portugal",                lat:  38.720618, lng:   -9.141763 },
  { name: "Lisbon, Portugal",                lat:  38.722310, lng:   -9.139247 },
  { name: "Lisbon, Portugal",                lat:  38.720185, lng:   -9.145570 },
  { name: "Lisbon, Portugal",                lat:  38.716236, lng:   -9.144738 },
  { name: "Lisbon, Portugal",                lat:  38.721451, lng:   -9.148177 },
  // Stockholm, Sweden
  { name: "Stockholm, Sweden",               lat:  59.332600, lng:   18.064900 },
  { name: "Stockholm, Sweden",               lat:  59.322527, lng:   18.070828 },
  { name: "Stockholm, Sweden",               lat:  59.329856, lng:   18.069383 },
  { name: "Stockholm, Sweden",               lat:  59.329224, lng:   18.064649 },
  { name: "Stockholm, Sweden",               lat:  59.335487, lng:   18.063266 },
  { name: "Stockholm, Sweden",               lat:  59.337895, lng:   18.061206 },
  // Lauterbrunnen, Switzerland
  { name: "Lauterbrunnen, Switzerland",      lat:  46.593900, lng:    7.908700 },
  // Tampere, Finland
  { name: "Tampere, Finland",                lat:  61.499100, lng:   23.787100 },
  // Moscow, Russia
  { name: "Moscow, Russia",                  lat:  55.755800, lng:   37.617600 },
  // Santorini, Greece
  { name: "Santorini, Greece",               lat:  36.461800, lng:   25.375300 },
  // Istanbul, Türkiye
  { name: "Istanbul, Türkiye",               lat:  41.008200, lng:   28.978400 },
  // Krasnoyarsk, Russia
  { name: "Krasnoyarsk, Russia",             lat:  56.018400, lng:   92.867200 },
  // New York City, USA
  { name: "New York City, USA",              lat:  40.758000, lng:  -73.985500 },
  { name: "New York City, USA",              lat:  40.751608, lng:  -73.990014 },
  { name: "New York City, USA",              lat:  40.753570, lng:  -73.986949 },
  { name: "New York City, USA",              lat:  40.760113, lng:  -73.984820 },
  { name: "New York City, USA",              lat:  40.750847, lng:  -73.978579 },
  { name: "New York City, USA",              lat:  40.749013, lng:  -73.981923 },
  { name: "New York City, USA",              lat:  40.759042, lng:  -73.978377 },
  // San Francisco, USA
  { name: "San Francisco, USA",              lat:  37.802400, lng: -122.405800 },
  // Holbrook, Arizona, USA
  { name: "Holbrook, Arizona, USA",          lat:  35.028000, lng: -110.697400 },
  // Mexico City, Mexico
  { name: "Mexico City, Mexico",             lat:  19.432600, lng:  -99.133200 },
  { name: "Mexico City, Mexico",             lat:  19.425726, lng:  -99.153654 },
  { name: "Mexico City, Mexico",             lat:  19.432861, lng:  -99.155360 },
  { name: "Mexico City, Mexico",             lat:  19.434595, lng:  -99.159110 },
  { name: "Mexico City, Mexico",             lat:  19.427649, lng:  -99.155725 },
  { name: "Mexico City, Mexico",             lat:  19.435401, lng:  -99.153444 },
  // Banff, Canada
  { name: "Banff, Canada",                   lat:  51.178400, lng: -115.570800 },
  // Rio de Janeiro, Brazil
  { name: "Rio de Janeiro, Brazil",          lat: -22.971100, lng:  -43.182200 },
  { name: "Rio de Janeiro, Brazil",          lat: -22.964744, lng:  -43.190686 },
  { name: "Rio de Janeiro, Brazil",          lat: -22.964024, lng:  -43.178677 },
  { name: "Rio de Janeiro, Brazil",          lat: -22.966080, lng:  -43.186990 },
  { name: "Rio de Janeiro, Brazil",          lat: -22.976436, lng:  -43.192497 },
  { name: "Rio de Janeiro, Brazil",          lat: -22.967944, lng:  -43.182766 },
  // Buenos Aires, Argentina
  { name: "Buenos Aires, Argentina",         lat: -34.603700, lng:  -58.381600 },
  { name: "Buenos Aires, Argentina",         lat: -34.594104, lng:  -58.378623 },
  { name: "Buenos Aires, Argentina",         lat: -34.596966, lng:  -58.385663 },
  { name: "Buenos Aires, Argentina",         lat: -34.601222, lng:  -58.378250 },
  { name: "Buenos Aires, Argentina",         lat: -34.604888, lng:  -58.380327 },
  { name: "Buenos Aires, Argentina",         lat: -34.598673, lng:  -58.375368 },
  // El Calafate, Argentina
  { name: "El Calafate, Argentina",          lat: -50.340000, lng:  -72.270000 },
  // Lima, Peru
  { name: "Lima, Peru",                      lat: -12.130000, lng:  -77.030000 },
  { name: "Lima, Peru",                      lat: -12.115899, lng:  -77.032987 },
  { name: "Lima, Peru",                      lat: -12.120383, lng:  -77.028228 },
  { name: "Lima, Peru",                      lat: -12.114790, lng:  -77.025768 },
  { name: "Lima, Peru",                      lat: -12.117471, lng:  -77.020365 },
  // San Pedro de Atacama, Chile
  { name: "San Pedro de Atacama, Chile",     lat: -22.908700, lng:  -68.199700 },
  // Tokyo, Japan
  { name: "Tokyo, Japan",                    lat:  35.671800, lng:  139.765000 },
  { name: "Tokyo, Japan",                    lat:  35.673876, lng:  139.735276 },
  { name: "Tokyo, Japan",                    lat:  35.684314, lng:  139.729111 },
  { name: "Tokyo, Japan",                    lat:  35.672835, lng:  139.731211 },
  { name: "Tokyo, Japan",                    lat:  35.672990, lng:  139.728229 },
  { name: "Tokyo, Japan",                    lat:  35.677658, lng:  139.732198 },
  { name: "Tokyo, Japan",                    lat:  35.684042, lng:  139.734348 },
  // Seoul, South Korea
  { name: "Seoul, South Korea",              lat:  37.497900, lng:  127.027600 },
  // Bangkok, Thailand
  { name: "Bangkok, Thailand",               lat:  13.756300, lng:  100.501800 },
  { name: "Bangkok, Thailand",               lat:  13.744962, lng:  100.515512 },
  { name: "Bangkok, Thailand",               lat:  13.752481, lng:  100.517074 },
  { name: "Bangkok, Thailand",               lat:  13.747820, lng:  100.513435 },
  { name: "Bangkok, Thailand",               lat:  13.748345, lng:  100.516524 },
  { name: "Bangkok, Thailand",               lat:  13.744119, lng:  100.512693 },
  // Singapore
  { name: "Singapore",                       lat:   1.304800, lng:  103.831800 },
  { name: "Singapore",                       lat:   1.298048, lng:  103.847961 },
  { name: "Singapore",                       lat:   1.297247, lng:  103.845388 },
  { name: "Singapore",                       lat:   1.301405, lng:  103.850013 },
  { name: "Singapore",                       lat:   1.299742, lng:  103.845988 },
  // Hong Kong
  { name: "Hong Kong",                       lat:  22.278300, lng:  114.174700 },
  { name: "Hong Kong",                       lat:  22.279784, lng:  114.174644 },
  { name: "Hong Kong",                       lat:  22.279608, lng:  114.165947 },
  { name: "Hong Kong",                       lat:  22.276400, lng:  114.168285 },
  { name: "Hong Kong",                       lat:  22.276741, lng:  114.175008 },
  // Mumbai, India
  { name: "Mumbai, India",                   lat:  19.076000, lng:   72.877700 },
  { name: "Mumbai, India",                   lat:  19.081357, lng:   72.840956 },
  { name: "Mumbai, India",                   lat:  19.079552, lng:   72.843789 },
  { name: "Mumbai, India",                   lat:  19.070141, lng:   72.838974 },
  { name: "Mumbai, India",                   lat:  19.078321, lng:   72.838499 },
  { name: "Mumbai, India",                   lat:  19.073009, lng:   72.844069 },
  // Jaipur, India
  { name: "Jaipur, India",                   lat:  26.912400, lng:   75.787300 },
  // Dubai, UAE
  { name: "Dubai, UAE",                      lat:  25.204800, lng:   55.270800 },
  { name: "Dubai, UAE",                      lat:  25.211105, lng:   55.289440 },
  { name: "Dubai, UAE",                      lat:  25.201632, lng:   55.277869 },
  { name: "Dubai, UAE",                      lat:  25.212578, lng:   55.283174 },
  { name: "Dubai, UAE",                      lat:  25.202609, lng:   55.286642 },
  // Taipei, Taiwan
  { name: "Taipei, Taiwan",                  lat:  25.033000, lng:  121.565400 },
  { name: "Taipei, Taiwan",                  lat:  25.038127, lng:  121.538054 },
  { name: "Taipei, Taiwan",                  lat:  25.042338, lng:  121.542829 },
  { name: "Taipei, Taiwan",                  lat:  25.041622, lng:  121.537403 },
  { name: "Taipei, Taiwan",                  lat:  25.038014, lng:  121.543457 },
  // Ulaanbaatar, Mongolia
  { name: "Ulaanbaatar, Mongolia",           lat:  47.918800, lng:  106.917600 },
  // Nairobi, Kenya
  { name: "Nairobi, Kenya",                  lat:  -1.286400, lng:   36.817200 },
  { name: "Nairobi, Kenya",                  lat:  -1.279063, lng:   36.820601 },
  { name: "Nairobi, Kenya",                  lat:  -1.285667, lng:   36.824785 },
  { name: "Nairobi, Kenya",                  lat:  -1.288407, lng:   36.814909 },
  { name: "Nairobi, Kenya",                  lat:  -1.284428, lng:   36.821609 },
  // Accra, Ghana
  { name: "Accra, Ghana",                    lat:   5.603700, lng:   -0.187000 },
  { name: "Accra, Ghana",                    lat:   5.559570, lng:   -0.196941 },
  { name: "Accra, Ghana",                    lat:   5.562837, lng:   -0.201573 },
  { name: "Accra, Ghana",                    lat:   5.573679, lng:   -0.195424 },
  { name: "Accra, Ghana",                    lat:   5.569515, lng:   -0.202948 },
  // Marrakech, Morocco
  { name: "Marrakech, Morocco",              lat:  31.629500, lng:   -7.981100 },
  // Sydney, Australia
  { name: "Sydney, Australia",               lat: -33.873700, lng:  151.206900 },
  { name: "Sydney, Australia",               lat: -33.866950, lng:  151.206258 },
  { name: "Sydney, Australia",               lat: -33.873113, lng:  151.208267 },
  { name: "Sydney, Australia",               lat: -33.868388, lng:  151.208391 },
  { name: "Sydney, Australia",               lat: -33.868786, lng:  151.204508 },
  { name: "Sydney, Australia",               lat: -33.870782, lng:  151.208224 },
  // Queenstown, New Zealand
  { name: "Queenstown, New Zealand",         lat: -45.031200, lng:  168.662600 },
  { name: "Queenstown, New Zealand",         lat: -45.032593, lng:  168.673062 },
  { name: "Queenstown, New Zealand",         lat: -45.027826, lng:  168.664439 },
  { name: "Queenstown, New Zealand",         lat: -45.034001, lng:  168.667295 },
  // Alice Springs, Australia
  { name: "Alice Springs, Australia",        lat: -23.698000, lng:  133.880700 },
  { name: "Alice Springs, Australia",        lat: -23.702842, lng:  133.882914 },
  { name: "Alice Springs, Australia",        lat: -23.696884, lng:  133.884182 },
  { name: "Alice Springs, Australia",        lat: -23.699803, lng:  133.879507 },
  // Tennant Creek, Australia
  { name: "Tennant Creek, Australia",        lat: -19.650000, lng:  134.190000 },
  // London, England
  { name: "London, England",                 lat:  51.516341, lng:   -0.122985 },
  { name: "London, England",                 lat:  51.512073, lng:   -0.120479 },
  { name: "London, England",                 lat:  51.506955, lng:   -0.115380 },
  { name: "London, England",                 lat:  51.512440, lng:   -0.115897 },
  { name: "London, England",                 lat:  51.518269, lng:   -0.113539 },
  { name: "London, England",                 lat:  51.514813, lng:   -0.113958 },
  // Berlin, Germany
  { name: "Berlin, Germany",                 lat:  52.515685, lng:   13.396655 },
  { name: "Berlin, Germany",                 lat:  52.512776, lng:   13.396407 },
  { name: "Berlin, Germany",                 lat:  52.511329, lng:   13.401722 },
  { name: "Berlin, Germany",                 lat:  52.520179, lng:   13.404447 },
  { name: "Berlin, Germany",                 lat:  52.517721, lng:   13.399103 },
  // Madrid, Spain
  { name: "Madrid, Spain",                   lat:  40.421890, lng:   -3.692396 },
  { name: "Madrid, Spain",                   lat:  40.427738, lng:   -3.695537 },
  { name: "Madrid, Spain",                   lat:  40.425667, lng:   -3.692940 },
  { name: "Madrid, Spain",                   lat:  40.426548, lng:   -3.686400 },
  { name: "Madrid, Spain",                   lat:  40.425397, lng:   -3.696389 },
  // Warsaw, Poland
  { name: "Warsaw, Poland",                  lat:  52.230737, lng:   21.011032 },
  { name: "Warsaw, Poland",                  lat:  52.236547, lng:   21.009069 },
  { name: "Warsaw, Poland",                  lat:  52.239154, lng:   21.012531 },
  { name: "Warsaw, Poland",                  lat:  52.233710, lng:   21.009556 },
  { name: "Warsaw, Poland",                  lat:  52.238698, lng:   21.005835 },
  // Dublin, Ireland
  { name: "Dublin, Ireland",                 lat:  53.353373, lng:   -6.262156 },
  { name: "Dublin, Ireland",                 lat:  53.350578, lng:   -6.265704 },
  { name: "Dublin, Ireland",                 lat:  53.351117, lng:   -6.260942 },
  { name: "Dublin, Ireland",                 lat:  53.345099, lng:   -6.254413 },
  { name: "Dublin, Ireland",                 lat:  53.345963, lng:   -6.263476 },
  // Prague, Czechia
  { name: "Prague, Czechia",                 lat:  50.076120, lng:   14.434527 },
  { name: "Prague, Czechia",                 lat:  50.079311, lng:   14.432877 },
  { name: "Prague, Czechia",                 lat:  50.088275, lng:   14.430283 },
  { name: "Prague, Czechia",                 lat:  50.087006, lng:   14.436044 },
  { name: "Prague, Czechia",                 lat:  50.079996, lng:   14.425177 },
  // Helsinki, Finland
  { name: "Helsinki, Finland",               lat:  60.166216, lng:   24.941302 },
  { name: "Helsinki, Finland",               lat:  60.175975, lng:   24.951356 },
  { name: "Helsinki, Finland",               lat:  60.172117, lng:   24.945191 },
  { name: "Helsinki, Finland",               lat:  60.170995, lng:   24.939383 },
  { name: "Helsinki, Finland",               lat:  60.168456, lng:   24.940443 },
  // Zurich, Switzerland
  { name: "Zurich, Switzerland",             lat:  47.376173, lng:    8.535460 },
  { name: "Zurich, Switzerland",             lat:  47.376202, lng:    8.540848 },
  { name: "Zurich, Switzerland",             lat:  47.383520, lng:    8.533419 },
  { name: "Zurich, Switzerland",             lat:  47.381348, lng:    8.542110 },
  { name: "Zurich, Switzerland",             lat:  47.372325, lng:    8.538324 },
  // Oslo, Norway
  { name: "Oslo, Norway",                    lat:  59.920714, lng:   10.742476 },
  { name: "Oslo, Norway",                    lat:  59.914182, lng:   10.742806 },
  { name: "Oslo, Norway",                    lat:  59.919588, lng:   10.747735 },
  { name: "Oslo, Norway",                    lat:  59.921250, lng:   10.736624 },
  { name: "Oslo, Norway",                    lat:  59.912267, lng:   10.748862 },
  // Chicago, USA
  { name: "Chicago, USA",                    lat:  41.888223, lng:  -87.624494 },
  { name: "Chicago, USA",                    lat:  41.890945, lng:  -87.621640 },
  { name: "Chicago, USA",                    lat:  41.886933, lng:  -87.620910 },
  { name: "Chicago, USA",                    lat:  41.887236, lng:  -87.627903 },
  { name: "Chicago, USA",                    lat:  41.884445, lng:  -87.622044 },
  // Los Angeles, USA
  { name: "Los Angeles, USA",                lat:  34.051705, lng: -118.245623 },
  { name: "Los Angeles, USA",                lat:  34.063281, lng: -118.255054 },
  { name: "Los Angeles, USA",                lat:  34.054464, lng: -118.253452 },
  { name: "Los Angeles, USA",                lat:  34.055562, lng: -118.250531 },
  { name: "Los Angeles, USA",                lat:  34.051595, lng: -118.252591 },
  // Seattle, USA
  { name: "Seattle, USA",                    lat:  47.612085, lng: -122.332238 },
  { name: "Seattle, USA",                    lat:  47.608436, lng: -122.324324 },
  { name: "Seattle, USA",                    lat:  47.604686, lng: -122.333929 },
  { name: "Seattle, USA",                    lat:  47.609029, lng: -122.330652 },
  { name: "Seattle, USA",                    lat:  47.604952, lng: -122.323868 },
  // Denver, USA
  { name: "Denver, USA",                     lat:  39.743273, lng: -104.987185 },
  { name: "Denver, USA",                     lat:  39.753202, lng: -104.990505 },
  { name: "Denver, USA",                     lat:  39.740729, lng: -104.992718 },
  { name: "Denver, USA",                     lat:  39.751582, lng: -104.987381 },
  // Miami, USA
  { name: "Miami, USA",                      lat:  25.774996, lng:  -80.197636 },
  { name: "Miami, USA",                      lat:  25.777133, lng:  -80.188285 },
  { name: "Miami, USA",                      lat:  25.780079, lng:  -80.189161 },
  { name: "Miami, USA",                      lat:  25.775116, lng:  -80.193980 },
  // Toronto, Canada
  { name: "Toronto, Canada",                 lat:  43.656588, lng:  -79.377166 },
  { name: "Toronto, Canada",                 lat:  43.660845, lng:  -79.387524 },
  { name: "Toronto, Canada",                 lat:  43.654972, lng:  -79.383420 },
  { name: "Toronto, Canada",                 lat:  43.662437, lng:  -79.376717 },
  { name: "Toronto, Canada",                 lat:  43.659897, lng:  -79.378405 },
  // Vancouver, Canada
  { name: "Vancouver, Canada",               lat:  49.284262, lng: -123.117431 },
  { name: "Vancouver, Canada",               lat:  49.281650, lng: -123.115590 },
  { name: "Vancouver, Canada",               lat:  49.278736, lng: -123.112282 },
  { name: "Vancouver, Canada",               lat:  49.280633, lng: -123.121955 },
  { name: "Vancouver, Canada",               lat:  49.278418, lng: -123.118518 },
  // Montreal, Canada
  { name: "Montreal, Canada",                lat:  45.511738, lng:  -73.558980 },
  { name: "Montreal, Canada",                lat:  45.502347, lng:  -73.565029 },
  { name: "Montreal, Canada",                lat:  45.513504, lng:  -73.566037 },
  { name: "Montreal, Canada",                lat:  45.511238, lng:  -73.569178 },
  // Sao Paulo, Brazil
  { name: "Sao Paulo, Brazil",               lat: -23.551773, lng:  -46.646104 },
  { name: "Sao Paulo, Brazil",               lat: -23.557785, lng:  -46.652848 },
  { name: "Sao Paulo, Brazil",               lat: -23.560978, lng:  -46.644556 },
  { name: "Sao Paulo, Brazil",               lat: -23.550419, lng:  -46.638154 },
  { name: "Sao Paulo, Brazil",               lat: -23.555283, lng:  -46.641620 },
  // Tel Aviv, Israel
  { name: "Tel Aviv, Israel",                lat:  32.078104, lng:   34.773874 },
  { name: "Tel Aviv, Israel",                lat:  32.079491, lng:   34.781143 },
  { name: "Tel Aviv, Israel",                lat:  32.081142, lng:   34.775544 },
  { name: "Tel Aviv, Israel",                lat:  32.073935, lng:   34.775310 },
  // Auckland, New Zealand
  { name: "Auckland, New Zealand",           lat: -36.844415, lng:  174.760094 },
  { name: "Auckland, New Zealand",           lat: -36.843755, lng:  174.763576 },
  { name: "Auckland, New Zealand",           lat: -36.844600, lng:  174.768172 },
  { name: "Auckland, New Zealand",           lat: -36.852307, lng:  174.764037 },
  // Athens, Greece
  { name: "Athens, Greece",                  lat:  37.980385, lng:   23.735283 },
  { name: "Athens, Greece",                  lat:  37.978079, lng:   23.733224 },
  { name: "Athens, Greece",                  lat:  37.977511, lng:   23.737658 },
  { name: "Athens, Greece",                  lat:  37.979811, lng:   23.738191 },
  { name: "Athens, Greece",                  lat:  37.982408, lng:   23.739269 },
  // Santiago, Chile
  { name: "Santiago, Chile",                 lat: -33.443681, lng:  -70.644596 },
  { name: "Santiago, Chile",                 lat: -33.436963, lng:  -70.647223 },
  { name: "Santiago, Chile",                 lat: -33.440551, lng:  -70.648154 },
  { name: "Santiago, Chile",                 lat: -33.440267, lng:  -70.644725 },
  { name: "Santiago, Chile",                 lat: -33.440790, lng:  -70.641283 },
  // Bogota, Colombia
  { name: "Bogota, Colombia",                lat:   4.657979, lng:  -74.075909 },
  { name: "Bogota, Colombia",                lat:   4.650250, lng:  -74.067608 },
  { name: "Bogota, Colombia",                lat:   4.655140, lng:  -74.067631 },
  { name: "Bogota, Colombia",                lat:   4.650779, lng:  -74.075984 },
  // Osaka, Japan
  { name: "Osaka, Japan",                    lat:  34.679958, lng:  135.500500 },
  { name: "Osaka, Japan",                    lat:  34.680710, lng:  135.508422 },
  { name: "Osaka, Japan",                    lat:  34.688891, lng:  135.507549 },
  { name: "Osaka, Japan",                    lat:  34.675953, lng:  135.500208 },
  // Kuala Lumpur, Malaysia
  { name: "Kuala Lumpur, Malaysia",          lat:   3.149557, lng:  101.698336 },
  { name: "Kuala Lumpur, Malaysia",          lat:   3.145715, lng:  101.693181 },
  { name: "Kuala Lumpur, Malaysia",          lat:   3.146905, lng:  101.696562 },
  { name: "Kuala Lumpur, Malaysia",          lat:   3.139548, lng:  101.695094 },
  // Delhi, India
  { name: "Delhi, India",                    lat:  28.621865, lng:   77.216821 },
  { name: "Delhi, India",                    lat:  28.617061, lng:   77.218662 },
  { name: "Delhi, India",                    lat:  28.623763, lng:   77.222170 },
  { name: "Delhi, India",                    lat:  28.621571, lng:   77.224624 },
  { name: "Delhi, India",                    lat:  28.617457, lng:   77.225076 },
  // Jakarta, Indonesia
  { name: "Jakarta, Indonesia",              lat:  -6.199907, lng:  106.830854 },
  { name: "Jakarta, Indonesia",              lat:  -6.197034, lng:  106.832936 },
  { name: "Jakarta, Indonesia",              lat:  -6.196610, lng:  106.826515 },
  { name: "Jakarta, Indonesia",              lat:  -6.193266, lng:  106.831114 },
  // Manila, Philippines
  { name: "Manila, Philippines",             lat:  14.582075, lng:  120.992538 },
  { name: "Manila, Philippines",             lat:  14.584000, lng:  120.988070 },
  { name: "Manila, Philippines",             lat:  14.581789, lng:  120.986273 },
  { name: "Manila, Philippines",             lat:  14.584586, lng:  120.991069 },
  // Istanbul, Turkiye
  { name: "Istanbul, Turkiye",               lat:  41.014823, lng:   28.975792 },
  { name: "Istanbul, Turkiye",               lat:  41.017449, lng:   28.972290 },
  { name: "Istanbul, Turkiye",               lat:  41.010964, lng:   28.978102 },
  { name: "Istanbul, Turkiye",               lat:  41.008412, lng:   28.976341 },
  { name: "Istanbul, Turkiye",               lat:  41.010510, lng:   28.971721 },
  // Cape Town, South Africa
  { name: "Cape Town, South Africa",         lat: -33.924309, lng:   18.426292 },
  { name: "Cape Town, South Africa",         lat: -33.917215, lng:   18.419442 },
  { name: "Cape Town, South Africa",         lat: -33.923498, lng:   18.421811 },
  { name: "Cape Town, South Africa",         lat: -33.916982, lng:   18.424667 },
  { name: "Cape Town, South Africa",         lat: -33.918475, lng:   18.430191 },
  // Johannesburg, South Africa
  { name: "Johannesburg, South Africa",      lat: -26.202537, lng:   28.039289 },
  { name: "Johannesburg, South Africa",      lat: -26.205287, lng:   28.036919 },
  { name: "Johannesburg, South Africa",      lat: -26.193033, lng:   28.043820 },
  { name: "Johannesburg, South Africa",      lat: -26.204674, lng:   28.042114 },
  // Lagos, Nigeria
  { name: "Lagos, Nigeria",                  lat:   6.457927, lng:    3.407694 },
  { name: "Lagos, Nigeria",                  lat:   6.454004, lng:    3.409249 },
  { name: "Lagos, Nigeria",                  lat:   6.458846, lng:    3.413045 },
  { name: "Lagos, Nigeria",                  lat:   6.449671, lng:    3.410309 },
  // Melbourne, Australia
  { name: "Melbourne, Australia",            lat: -37.815181, lng:  144.963525 },
  { name: "Melbourne, Australia",            lat: -37.806509, lng:  144.962846 },
  { name: "Melbourne, Australia",            lat: -37.808318, lng:  144.960359 },
  { name: "Melbourne, Australia",            lat: -37.814345, lng:  144.970218 },
  { name: "Melbourne, Australia",            lat: -37.808348, lng:  144.967768 },
  // Brisbane, Australia
  { name: "Brisbane, Australia",             lat: -27.469844, lng:  153.030038 },
  { name: "Brisbane, Australia",             lat: -27.461646, lng:  153.020588 },
  { name: "Brisbane, Australia",             lat: -27.467717, lng:  153.022266 },
  { name: "Brisbane, Australia",             lat: -27.463676, lng:  153.025241 },
  // Perth, Australia
  { name: "Perth, Australia",                lat: -31.947071, lng:  115.865828 },
  { name: "Perth, Australia",                lat: -31.952049, lng:  115.855118 },
  { name: "Perth, Australia",                lat: -31.951110, lng:  115.858208 },
  { name: "Perth, Australia",                lat: -31.957441, lng:  115.864990 },
  // Reykjavik, Iceland
  { name: "Reykjavik, Iceland",              lat:  64.139753, lng:  -21.915589 },
  { name: "Reykjavik, Iceland",              lat:  64.136418, lng:  -21.918249 },
  { name: "Reykjavik, Iceland",              lat:  64.144986, lng:  -21.914655 },
  { name: "Reykjavik, Iceland",              lat:  64.144860, lng:  -21.925043 },
  // Flagstaff, Arizona, USA
  { name: "Flagstaff, Arizona, USA",         lat:  35.196901, lng: -111.650734 },
  { name: "Flagstaff, Arizona, USA",         lat:  35.193798, lng: -111.636909 },
  { name: "Flagstaff, Arizona, USA",         lat:  35.197767, lng: -111.646491 },
  // Inverness, Scotland
  { name: "Inverness, Scotland",             lat:  57.475124, lng:   -4.225445 },
  { name: "Inverness, Scotland",             lat:  57.476810, lng:   -4.228320 },
  { name: "Inverness, Scotland",             lat:  57.472883, lng:   -4.229475 },
];
