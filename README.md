# Pharmacist PYQ Project

A single-file, offline-first previous-year-question (PYQ) practice app for Pharmacist exams.

## What's here

- `index.html` - the entire app: question bank, UI, and logic in one self-contained file (~38.6 MB).
- `images/` - local copies of explanation images that are otherwise hosted externally. The app
  works without this folder (it falls back to loading images over the internet), but having it
  locally means explanation images show up with no network dependency.

## Running locally

Just open `index.html` in a browser. No build step, no server required.

## Deploying

This folder is designed to be published as-is by any static file host (GitHub Pages, S3 + CloudFront,
Netlify, etc.) - `index.html` is the entry point.
