-- Contour tiles: only the shapefile layers in contours.json (500 m, 50 m and 10 m lines, each
-- with its own minimum zoom); OSM objects are ignored.
node_keys = {}
way_keys = { "potka:none" }
function node_function() end
function way_function() end
