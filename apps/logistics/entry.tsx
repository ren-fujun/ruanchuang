import React from 'react'
import {createRoot} from 'react-dom/client'
import {LogisticsApp} from './App'
import '../../src/styles/staff-theme.css'
import './styles.css'
import '../shared/staff-portal.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LogisticsApp />
  </React.StrictMode>,
)
