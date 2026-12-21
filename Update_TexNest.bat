@echo off
title TexNest updater
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-texnest.ps1"
