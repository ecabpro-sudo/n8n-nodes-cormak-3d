# Security

Report suspected vulnerabilities privately to support@cormak.app. Include the package and n8n versions, the affected operation, and a minimal reproduction with credentials and signed model URLs removed. Please allow maintainers time to investigate before publishing technical details.

Store API keys in n8n's credential manager. Revoke a key in the Cormak API dashboard if it was shared. Treat model URLs as private until they expire. Place external image retrieval in an upstream n8n node and restrict image URLs to origins you control. Use a separate, limited Cormak key for each automation.
