// Router Logic (Hash-Based for Local Compatibility)

// Helper: Safe JSON Parse to prevent crashes
function safeJSONParse(key, fallback) {
    try {
        const item = localStorage.getItem(key);
        return item ? JSON.parse(item) : fallback;
    } catch (e) {
        console.error(`Error parsing ${key}:`, e);
        return fallback;
    }
}

// State
let savedJobs = safeJSONParse('kodnest_saved_jobs', []);
let userPreferences = safeJSONParse('jobTrackerPreferences', {});

// Ensure userPreferences is an object
if (typeof userPreferences !== 'object' || userPreferences === null) {
    userPreferences = {};
}

// Helper: Format Posted Date
function formatPostedDate(days) {
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return `${days} days ago`;
}

// Helper: Check if job is saved
function isSaved(id) {
    return Array.isArray(savedJobs) && savedJobs.includes(id);
}

// Helper: Toggle Save
window.toggleSave = function (id) {
    if (!Array.isArray(savedJobs)) savedJobs = [];

    if (savedJobs.includes(id)) {
        savedJobs = savedJobs.filter(jobId => jobId !== id);
    } else {
        savedJobs.push(id);
    }
    localStorage.setItem('kodnest_saved_jobs', JSON.stringify(savedJobs));

    // Re-render based on current view
    const hash = window.location.hash;
    if (hash === '#/saved') renderRoute();
    else {
        const btn = document.getElementById(`save-btn-${id}`);
        if (btn) {
            btn.textContent = isSaved(id) ? 'Saved' : 'Save';
            btn.classList.toggle('btn-primary', !isSaved(id));
            btn.classList.toggle('btn-secondary', isSaved(id));
            btn.classList.toggle('saved-active', isSaved(id));
        }
    }
}

// MATCHING ENGINE
function calculateMatchScore(job) {
    try {
        if (!userPreferences || Object.keys(userPreferences).length === 0) return 0;

        let score = 0;
        const { roleKeywords, preferredLocations, preferredMode, experienceLevel, skills } = userPreferences;

        // 1. Role Keywords
        if (roleKeywords && typeof roleKeywords === 'string') {
            const keywords = roleKeywords.split(',').map(k => k.trim().toLowerCase()).filter(k => k);
            const titleMatch = keywords.some(k => job.title.toLowerCase().includes(k));
            const descMatch = keywords.some(k => job.description.toLowerCase().includes(k));
            if (titleMatch) score += 25;
            if (descMatch) score += 15;
        }

        // 2. Location
        if (preferredLocations && Array.isArray(preferredLocations) && preferredLocations.length > 0) {
            const jobLoc = job.location.toLowerCase();
            const locMatch = preferredLocations.some(loc => jobLoc.includes(loc.toLowerCase()));
            if (locMatch) score += 15;
        }

        // 3. Work Mode
        if (preferredMode && Array.isArray(preferredMode) && preferredMode.length > 0) {
            if (preferredMode.includes(job.mode)) score += 10;
        }

        // 4. Experience
        if (experienceLevel === job.experience) score += 10;

        // 5. Skills Overlap
        if (skills && typeof skills === 'string') {
            const userSkills = skills.split(',').map(s => s.trim().toLowerCase()).filter(s => s);
            const jobSkillsLower = job.skills.map(s => s.toLowerCase());
            const hasOverlap = userSkills.some(us => jobSkillsLower.some(js => js.includes(us) || us.includes(js)));
            if (hasOverlap) score += 15;
        }

        // 6. Recency
        if (job.postedDaysAgo <= 2) score += 5;

        // 7. Source
        if (job.source === 'LinkedIn') score += 5;

        return Math.min(score, 100);
    } catch (e) {
        console.warn('Scoring error:', e);
        return 0;
    }
}

function getScoreColorClass(score) {
    if (score >= 80) return 'score-green';
    if (score >= 60) return 'score-amber';
    if (score >= 40) return 'score-neutral';
    return 'score-grey';
}

// Status Tracking Logic
let jobStatus = safeJSONParse('jobTrackerStatus', {});
let statusHistory = safeJSONParse('jobTrackerStatusHistory', []);

// Helper: Get Status
function getJobStatus(id) {
    return jobStatus[id] || 'Not Applied';
}

// Helper: Update Status
window.updateJobStatus = function (id, newStatus) {
    const oldStatus = getJobStatus(id);
    if (oldStatus === newStatus) return;

    // 1. Update State
    jobStatus[id] = newStatus;
    localStorage.setItem('jobTrackerStatus', JSON.stringify(jobStatus));

    // 2. Log History
    const job = jobs.find(j => j.id === id);
    if (job) {
        statusHistory.unshift({
            jobId: id,
            title: job.title,
            company: job.company,
            status: newStatus,
            date: new Date().toISOString()
        });
        // Keep last 50
        if (statusHistory.length > 50) statusHistory = statusHistory.slice(0, 50);
        localStorage.setItem('jobTrackerStatusHistory', JSON.stringify(statusHistory));
    }

    // 3. Show Toast
    showToast(`Status updated: ${newStatus}`);

    // 4. Visual Update (Badge Color)
    const select = document.getElementById(`status-select-${id}`);
    if (select) {
        select.className = `status-select status-badge-${newStatus.toLowerCase().replace(' ', '-')}`;
    }

    // 5. Re-render if filtering by status to remove non-matching items immediately
    if (currentFilters.status && currentFilters.status !== 'All') {
        renderDashboardJobs();
    }
};

function showToast(message) {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        document.body.appendChild(container); // Ensure it's in body
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>✅</span> ${message}`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Logic: Filters
let currentFilters = {
    search: '',
    location: '',
    mode: '',
    experience: '',
    source: '',
    sort: 'Latest',
    showMatchesOnly: false,
    status: 'All'
};

window.updateFilters = function (type, value) {
    if (type === 'showMatchesOnly') {
        currentFilters.showMatchesOnly = value;
    } else {
        currentFilters[type] = value;
    }
    renderDashboardJobs();
}

// Render Dashboard
function renderDashboardJobs() {
    const container = document.getElementById('jobs-container');
    const banner = document.getElementById('pref-banner');
    if (!container) return;

    try {
        if (typeof jobs === 'undefined' || !Array.isArray(jobs)) {
            container.innerHTML = '<div style="padding: 40px; text-align: center; color: red;">Error: Job data not found.</div>';
            return;
        }

        const hasPrefs = userPreferences && (
            (userPreferences.roleKeywords && userPreferences.roleKeywords.length > 0) ||
            (userPreferences.preferredLocations && userPreferences.preferredLocations.length > 0) ||
            (userPreferences.preferredMode && userPreferences.preferredMode.length > 0) ||
            (userPreferences.experienceLevel && userPreferences.experienceLevel.length > 0) ||
            (userPreferences.skills && userPreferences.skills.length > 0)
        );
        const minScore = parseInt(userPreferences?.minMatchScore || 40);

        if (banner) {
            banner.style.display = hasPrefs ? 'none' : 'block';
        }

        let processedJobs = jobs.map(job => {
            // Only calculate if we have prefs, else 0
            return {
                ...job,
                score: hasPrefs ? calculateMatchScore(job) : 0,
                status: getJobStatus(job.id)
            };
        });

        let filtered = processedJobs.filter(job => {
            const matchSearch = !currentFilters.search ||
                job.title.toLowerCase().includes(currentFilters.search.toLowerCase()) ||
                job.company.toLowerCase().includes(currentFilters.search.toLowerCase());

            const matchLocation = !currentFilters.location || job.location.includes(currentFilters.location);
            const matchMode = !currentFilters.mode || job.mode === currentFilters.mode;
            const matchExp = !currentFilters.experience || job.experience === currentFilters.experience;
            const matchSource = !currentFilters.source || job.source === currentFilters.source;

            // Strict Toggle Logic: Only show if above threshold AND prefs match
            const matchScoreOutput = currentFilters.showMatchesOnly ? (job.score >= minScore) : true;

            // Status Filter
            const matchStatus = currentFilters.status === 'All' || !currentFilters.status || job.status === currentFilters.status;

            return matchSearch && matchLocation && matchMode && matchExp && matchSource && matchScoreOutput && matchStatus;
        });

        if (currentFilters.sort === 'Latest') {
            filtered.sort((a, b) => a.postedDaysAgo - b.postedDaysAgo);
        } else if (currentFilters.sort === 'Match Score') {
            filtered.sort((a, b) => b.score - a.score);
        } else if (currentFilters.sort === 'Salary High-Low') {
            const getSal = (s) => parseInt(s.match(/\d+/) || [0]);
            filtered.sort((a, b) => getSal(b.salaryRange) - getSal(a.salaryRange));
        }

        if (filtered.length === 0) {
            container.innerHTML = `
                <div style="text-align: center; padding: 60px; grid-column: 1/-1; border: 1px dashed var(--border-subtle); border-radius: 8px;">
                    <h3 style="margin-bottom: 8px;">No roles match your criteria</h3>
                    <p style="color: var(--text-secondary);">Adjust filters or lower threshold.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = filtered.map(job => `
            <div class="job-card">
                <div class="job-header">
                    <div>
                        <div class="job-title">${job.title}</div>
                        <div class="job-company">${job.company}</div>
                    </div>
                    ${hasPrefs ? `
                        <div class="score-badge ${getScoreColorClass(job.score)}">
                            ${job.score}% Match
                        </div>
                    ` : `<span class="source-badge">${job.source}</span>`}
                </div>
                
                <div class="job-meta">
                    <div class="meta-item">📍 ${job.location} (${job.mode})</div>
                    <div class="meta-item">💼 ${job.experience}</div>
                </div>

                <div style="margin-bottom: 16px;">
                    <span class="salary-tag">${job.salaryRange}</span>
                </div>

                <div class="job-footer">
                    <span class="days-ago">${formatPostedDate(job.postedDaysAgo)}</span>
                    <div class="card-actions" style="display: flex; align-items: center; gap: 8px;">
                         <select id="status-select-${job.id}" 
                                class="status-select status-badge-${job.status.toLowerCase().replace(' ', '-')}"
                                onchange="updateJobStatus(${job.id}, this.value)">
                            <option value="Not Applied" ${job.status === 'Not Applied' ? 'selected' : ''}>Not Applied</option>
                            <option value="Applied" ${job.status === 'Applied' ? 'selected' : ''}>Applied</option>
                            <option value="Rejected" ${job.status === 'Rejected' ? 'selected' : ''}>Rejected</option>
                            <option value="Selected" ${job.status === 'Selected' ? 'selected' : ''}>Selected</option>
                        </select>
                        <button class="btn btn-secondary btn-sm ${isSaved(job.id) ? 'saved-active' : ''}" 
                                id="save-btn-${job.id}" 
                                onclick="toggleSave(${job.id})">
                            ${isSaved(job.id) ? 'Saved' : 'Save'}
                        </button>
                        <button class="btn btn-primary btn-sm" onclick="openJobModal(${job.id})">View</button>
                    </div>
                </div>
            </div>
        `).join('');

    } catch (err) {
        console.error('Render error:', err);
        container.innerHTML = '<div style="padding: 20px; color: red; text-align: center;">Something went wrong rendering jobs. Please clear preferences and reload.</div>';
    }
}


// Settings Logic
window.toggleChip = function (el) {
    el.classList.toggle('selected');
}

window.savePreferences = function () {
    const roleKeywords = document.getElementById('pref-role').value;

    // Get Locations from Chips
    const validLocs = Array.from(document.querySelectorAll('#loc-chips .chip.selected'))
        .map(chip => chip.textContent.trim());

    // Get Modes from Chips
    const modeOpts = Array.from(document.querySelectorAll('#mode-chips .chip.selected'))
        .map(chip => chip.textContent.trim());

    const experienceLevel = document.getElementById('pref-exp').value;
    const skills = document.getElementById('pref-skills').value;
    const minMatchScore = document.getElementById('pref-score').value;

    userPreferences = {
        roleKeywords,
        preferredLocations: validLocs,
        preferredMode: modeOpts,
        experienceLevel,
        skills,
        minMatchScore
    };

    localStorage.setItem('jobTrackerPreferences', JSON.stringify(userPreferences));

    // Auto-apply filters
    currentFilters.sort = 'Match Score';
    currentFilters.showMatchesOnly = true;

    // Show toast instead of alert for premium feel
    showToast('Preferences Saved! Dashboard updated.');

    // Slight delay to let toast be read, then navigate
    setTimeout(() => {
        navigateTo('/dashboard');
    }, 1000);
}


// Modal Logic
window.openJobModal = function (id) {
    try {
        const job = jobs.find(j => j.id === id);
        if (!job) {
            console.error('Job not found:', id);
            return;
        }

        // Calculate score for modal context
        const score = calculateMatchScore(job);
        const hasPrefs = userPreferences && (
            (userPreferences.roleKeywords && userPreferences.roleKeywords.length > 0) ||
            (userPreferences.preferredLocations && userPreferences.preferredLocations.length > 0) ||
            (userPreferences.preferredMode && userPreferences.preferredMode.length > 0) ||
            (userPreferences.experienceLevel && userPreferences.experienceLevel.length > 0) ||
            (userPreferences.skills && userPreferences.skills.length > 0)
        );

        const modalHtml = `
            <div class="modal-overlay active" onclick="closeJobModal(event)">
                <div class="modal-content">
                    <button class="close-modal" onclick="closeJobModal(event)">&times;</button>
                    <div class="modal-header">
                        <div style="display:flex; justify-content:space-between; align-items:start;">
                            <h2 style="margin-bottom: 8px;">${job.title}</h2>
                            ${hasPrefs ?
                `<span class="score-badge ${getScoreColorClass(score)}">${score}% Match</span>` : ''}
                        </div>
                        <p style="color: var(--text-secondary); font-weight: 500;">
                            ${job.company} • ${job.location} (${job.mode})
                        </p>
                    </div>
                    <div style="margin-bottom: 24px;">
                        <h3 style="font-size: 16px; margin-bottom: 12px;">About the Role</h3>
                        <p style="color: var(--text-secondary); white-space: pre-line;">${job.description}</p>
                    </div>
                    <div style="margin-bottom: 32px;">
                        <h3 style="font-size: 16px; margin-bottom: 12px;">Skills</h3>
                        <div>
                            ${job.skills.map(skill => `<span class="skill-tag">${skill}</span>`).join('')}
                        </div>
                    </div>
                    <div style="display: flex; gap: 16px;">
                        <a href="${job.applyUrl}" target="_blank" class="btn btn-primary btn-full">Apply Now</a>
                    </div>
                </div>
            </div>
        `;

        const div = document.createElement('div');
        div.innerHTML = modalHtml;
        document.body.appendChild(div.firstElementChild);
    } catch (e) {
        console.error('Error opening modal:', e);
        alert('Could not open job details. Please try again.');
    }
}

window.closeJobModal = function (e) {
    if (e.target.classList.contains('modal-overlay') || e.target.classList.contains('close-modal')) {
        const modal = document.querySelector('.modal-overlay');
        if (modal) modal.remove();
    }
}


const routes = {
    '/': {
        render: () => `
            <div class="landing-hero" style="text-align: center; padding-top: 60px;">
                <h1 style="font-size: 48px; margin-bottom: 16px;">Stop Missing The Right Jobs.</h1>
                <p style="font-size: 20px; color: var(--text-secondary); margin-bottom: 40px;">Precision-matched job discovery delivered daily at 9AM.</p>
                <a href="#/settings" class="btn btn-primary" style="padding: 12px 32px; font-size: 16px;">Start Tracking</a>
            </div>
        `
    },
    '/dashboard': {
        render: () => `
            <!-- Pref Banner -->
            <div id="pref-banner" style="background: #E3F2FD; padding: 16px; border-radius: 8px; margin-bottom: 24px; display: none; border: 1px solid #BBDEFB;">
                <strong>Set your preferences</strong> to activate intelligent matching. 
                <a href="#/settings" style="text-decoration:underline;">Configure Now</a>
            </div>

            <!-- Enhanced Filter Bar -->
            <div class="filter-bar">
                <input type="text" class="search-input" placeholder="Search..." oninput="updateFilters('search', this.value)">
                
                <select class="filter-select" onchange="updateFilters('location', this.value)">
                    <option value="">Location</option>
                    <option value="Bangalore">Bangalore</option>
                    <option value="Hyderabad">Hyderabad</option>
                    <option value="Pune">Pune</option>
                    <option value="Remote">Remote</option>
                    <option value="Mumbai">Mumbai</option>
                    <option value="Gurgaon">Gurgaon</option>
                    <option value="Chennai">Chennai</option>
                </select>

                <select class="filter-select" onchange="updateFilters('mode', this.value)">
                    <option value="">Work Mode</option>
                    <option value="Remote">Remote</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="Onsite">Onsite</option>
                </select>

                <select class="filter-select" onchange="updateFilters('experience', this.value)">
                    <option value="">Experience</option>
                    <option value="Fresher">Fresher</option>
                    <option value="0-1 years">0-1 years</option>
                    <option value="1-3 years">1-3 years</option>
                    <option value="2-4 years">2-4 years</option>
                    <option value="3-5 years">3-5 years</option>
                    <option value="5+ years">5+ years</option>
                </select>

                <select class="filter-select" onchange="updateFilters('source', this.value)">
                    <option value="">Source</option>
                    <option value="LinkedIn">LinkedIn</option>
                    <option value="Naukri">Naukri</option>
                    <option value="Indeed">Indeed</option>
                </select>
                
                 <select class="filter-select" onchange="updateFilters('status', this.value)">
                    <option value="All" ${currentFilters.status === 'All' ? 'selected' : ''}>Status: All</option>
                    <option value="Not Applied" ${currentFilters.status === 'Not Applied' ? 'selected' : ''}>Status: Not Applied</option>
                    <option value="Applied" ${currentFilters.status === 'Applied' ? 'selected' : ''}>Status: Applied</option>
                    <option value="Rejected" ${currentFilters.status === 'Rejected' ? 'selected' : ''}>Status: Rejected</option>
                    <option value="Selected" ${currentFilters.status === 'Selected' ? 'selected' : ''}>Status: Selected</option>
                </select>

                <select class="filter-select" onchange="updateFilters('sort', this.value)">
                    <option value="Latest" ${currentFilters.sort === 'Latest' ? 'selected' : ''}>Sort: Latest</option>
                    <option value="Match Score" ${currentFilters.sort === 'Match Score' ? 'selected' : ''}>Sort: Match Score</option>
                    <option value="Salary High-Low" ${currentFilters.sort === 'Salary High-Low' ? 'selected' : ''}>Sort: Salary</option>
                </select>

                <div style="display: flex; align-items: center; gap: 8px; padding-left: 12px; border-left: 1px solid var(--border-subtle);">
                    <input type="checkbox" id="match-toggle" onchange="updateFilters('showMatchesOnly', this.checked)" ${currentFilters.showMatchesOnly ? 'checked' : ''}>
                    <label for="match-toggle" style="font-size: 14px; user-select: none; cursor: pointer;">Matches Only</label>
                </div>
            </div>
            
            <div id="jobs-container" class="jobs-grid">
                <!-- Jobs Rendered Here -->
            </div>
        `,
        afterRender: () => {
            renderDashboardJobs();
        }
    },
    '/settings': {
        render: () => {
            const p = userPreferences || {};

            // Helper to check if item is selected
            const hasLoc = (val) => p.preferredLocations && Array.isArray(p.preferredLocations) && p.preferredLocations.includes(val);
            const hasMode = (val) => p.preferredMode && Array.isArray(p.preferredMode) && p.preferredMode.includes(val);

            const locations = ['Bangalore', 'Hyderabad', 'Pune', 'Mumbai', 'Gurgaon', 'Chennai', 'Noida', 'Remote'];
            const modes = ['Remote', 'Hybrid', 'Onsite'];

            return `
            <div class="settings-container">
                <div class="settings-card">
                    <h1 style="margin-bottom: 8px;">Preferences</h1>
                    <p style="color: var(--text-secondary); margin-bottom: 40px;">Customize your job matching criteria.</p>
                    
                    <div class="form-section">
                        <label class="form-label">Role Keywords <span class="form-hint">(comma separated)</span></label>
                        <input type="text" id="pref-role" class="form-input" value="${p.roleKeywords || ''}" placeholder="e.g. Frontend Developer, React, Java">
                    </div>

                    <div class="form-section">
                        <label class="form-label">Preferred Locations</label>
                        <div class="chip-grid" id="loc-chips">
                            ${locations.map(loc => `
                                <div class="chip ${hasLoc(loc) ? 'selected' : ''}" onclick="toggleChip(this)">${loc}</div>
                            `).join('')}
                        </div>
                    </div>

                    <div class="form-section">
                        <label class="form-label">Work Mode</label>
                        <div class="chip-grid" id="mode-chips">
                            ${modes.map(mode => `
                                <div class="chip ${hasMode(mode) ? 'selected' : ''}" onclick="toggleChip(this)">${mode}</div>
                            `).join('')}
                        </div>
                    </div>

                    <div class="form-section">
                        <label class="form-label">Experience Level</label>
                        <select id="pref-exp" class="form-input" style="cursor:pointer;">
                            <option value="">Select Level</option>
                            <option value="Fresher" ${p.experienceLevel === 'Fresher' ? 'selected' : ''}>Fresher</option>
                            <option value="0-1 years" ${p.experienceLevel === '0-1 years' ? 'selected' : ''}>0-1 years</option>
                            <option value="1-3 years" ${p.experienceLevel === '1-3 years' ? 'selected' : ''}>1-3 years</option>
                            <option value="2-4 years" ${p.experienceLevel === '2-4 years' ? 'selected' : ''}>2-4 years</option>
                            <option value="2-5 years" ${p.experienceLevel === '2-5 years' ? 'selected' : ''}>2-5 years</option>
                            <option value="3-5 years" ${p.experienceLevel === '3-5 years' ? 'selected' : ''}>3-5 years</option>
                            <option value="5+ years" ${p.experienceLevel === '5+ years' ? 'selected' : ''}>5+ years</option>
                        </select>
                    </div>

                    <div class="form-section">
                        <label class="form-label">Skills <span class="form-hint">(comma separated)</span></label>
                        <input type="text" id="pref-skills" class="form-input" value="${p.skills || ''}" placeholder="e.g. JavaScript, Python, SQL">
                    </div>

                    <div class="form-section">
                        <label class="form-label">Minimum Match Score</label>
                        <div class="range-container">
                            <input type="range" id="pref-score" class="range-slider" min="0" max="100" value="${p.minMatchScore || 40}" 
                                oninput="document.getElementById('score-val').textContent = this.value">
                            <div class="score-display"><span id="score-val">${p.minMatchScore || 40}</span>%</div>
                        </div>
                    </div>

                    <div style="margin-top: 48px; text-align: right; border-top: 1px solid var(--border-subtle); padding-top: 24px;">
                        <button class="btn btn-primary" style="padding: 14px 32px; font-size: 16px;" onclick="savePreferences()">Save Preferences</button>
                    </div>
                </div>
            </div>
            `;
        }
    },
    '/saved': {
        render: () => {
            const savedJobList = jobs.filter(job => Array.isArray(savedJobs) && savedJobs.includes(job.id));
            if (savedJobList.length === 0) {
                return `
                    <div class="empty-state" style="text-align: center; padding: 80px 20px;">
                        <div style="font-size: 48px; margin-bottom: 24px; opacity: 0.5;">🔖</div>
                        <h2 style="font-size: 24px; margin-bottom: 8px;">Your shortlist is empty</h2>
                        <p style="color: var(--text-secondary);">Jobs you save will appear here for review.</p>
                    </div>
                `;
            }
            return `
                <h1 style="margin-bottom: 24px;">Saved Jobs (${savedJobList.length})</h1>
                <div class="jobs-grid">
                    ${savedJobList.map(job => `
                         <div class="job-card">
                            <div class="job-header">
                                <div><div class="job-title">${job.title}</div><div class="job-company">${job.company}</div></div>
                                <span class="source-badge">${job.source}</span>
                            </div>
                            <div class="job-meta">
                                <div class="meta-item">📍 ${job.location}</div>
                                <div class="meta-item">💼 ${job.experience}</div>
                            </div>
                            <div style="margin-bottom: 16px;"><span class="salary-tag">${job.salaryRange}</span></div>
                            <div class="job-footer">
                                <span class="days-ago">${formatPostedDate(job.postedDaysAgo)}</span>
                                <div class="card-actions" style="display: flex; align-items: center; gap: 8px;">
                                     <select id="status-select-saved-${job.id}" 
                                            class="status-select status-badge-${(getJobStatus(job.id)).toLowerCase().replace(' ', '-')}"
                                            onchange="updateJobStatus(${job.id}, this.value)">
                                        <option value="Not Applied" ${getJobStatus(job.id) === 'Not Applied' ? 'selected' : ''}>Not Applied</option>
                                        <option value="Applied" ${getJobStatus(job.id) === 'Applied' ? 'selected' : ''}>Applied</option>
                                        <option value="Rejected" ${getJobStatus(job.id) === 'Rejected' ? 'selected' : ''}>Rejected</option>
                                        <option value="Selected" ${getJobStatus(job.id) === 'Selected' ? 'selected' : ''}>Selected</option>
                                    </select>
                                    <button class="btn btn-primary btn-sm" onclick="openJobModal(${job.id})">View</button>
                                    <button class="btn btn-secondary btn-sm" onclick="toggleSave(${job.id})">Remove</button>
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        }
    },
    '/digest': {
        render: () => {
            // Check for Preferences first
            const hasPrefs = userPreferences && (
                (userPreferences.roleKeywords && userPreferences.roleKeywords.length > 0) ||
                (userPreferences.preferredLocations && userPreferences.preferredLocations.length > 0) ||
                (userPreferences.preferredMode && userPreferences.preferredMode.length > 0) ||
                (userPreferences.experienceLevel && userPreferences.experienceLevel.length > 0) ||
                (userPreferences.skills && userPreferences.skills.length > 0)
            );

            if (!hasPrefs) {
                return `
                    <div class="empty-state" style="text-align: center; padding: 80px 20px;">
                        <div style="font-size: 48px; margin-bottom: 24px;">⚙️</div>
                        <h2 style="font-size: 24px; margin-bottom: 8px;">Set preferences to generate a personalized digest.</h2>
                        <a href="#/settings" class="btn btn-primary" style="margin-top: 16px;">Configure Preferences</a>
                    </div>
                `;
            }

            // Digest Logic
            const today = new Date().toISOString().split('T')[0];
            const digestKey = `jobTrackerDigest_${today}`;
            let digestData = safeJSONParse(digestKey, null);

            // Container for Generate Button
            if (!digestData) {
                return `
                    <div style="text-align: center; padding: 80px 20px;">
                        <div style="font-size: 48px; margin-bottom: 24px;">🌅</div>
                        <h2 style="font-size: 24px; margin-bottom: 8px;">Your Daily Digest</h2>
                        <p style="color: var(--text-secondary); margin-bottom: 32px;">Get a curated list of your top matches for ${new Date().toLocaleDateString()}.</p>
                        <button onclick="generateDigest('${digestKey}')" class="btn btn-primary">Generate Today's 9AM Digest (Simulated)</button>
                        <p style="font-size: 12px; color: #999; margin-top: 24px;">Demo Mode: Daily 9AM trigger simulated manually.</p>
                    </div>
                `;
            }

            // Digest Exists

            // Build History Section
            let historyHtml = '';
            if (statusHistory && statusHistory.length > 0) {
                historyHtml = `
                    <div class="digest-history-section">
                        <h3 style="font-size: 16px; margin-bottom: 12px;">Recent Status Updates</h3>
                        ${statusHistory.map(item => `
                            <div class="history-item">
                                <strong>${item.title}</strong> (${item.company}) 
                                <span style="float:right;">${item.status}</span>
                            </div>
                        `).join('')}
                    </div>
                `;
            }

            return `
                <div style="display: flex; flex-direction: column; align-items: center;">
                    <div class="digest-actions">
                        <button class="digest-action-btn" onclick="copyDigest()">
                            <span>📋</span> Copy to Clipboard
                        </button>
                        <button class="digest-action-btn" onclick="emailDigest()">
                            <span>📧</span> Create Email Draft
                        </button>
                    </div>

                    <div id="digest-content" class="digest-container">
                        <div class="digest-header">
                            <h2 style="font-family: var(--font-heading); margin:0;">Top ${digestData.jobs.length} Jobs For You</h2>
                            <div class="digest-date">${new Date(digestData.date).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                        </div>
                        <div class="digest-body">
                            ${(digestData.jobs.length === 0) ?
                    '<div style="padding:24px; text-align:center;">No matching roles today.</div>' :
                    digestData.jobs.map(job => `
                                <div class="digest-item">
                                    <div class="digest-job-main">
                                        <a href="#" style="text-decoration:none;" onclick="event.preventDefault(); openJobModal(${job.id})">
                                            <span class="digest-job-title">${job.title}</span>
                                        </a>
                                        <div class="digest-job-company">${job.company}</div>
                                        <div class="digest-meta">
                                            ${job.location} • ${job.experience}
                                        </div>
                                    </div>
                                    <div class="digest-score" style="color: ${getScoreColor(job.score)}">
                                        ${job.score}%
                                    </div>
                                    <a href="${job.applyUrl}" target="_blank" class="btn btn-primary btn-sm" style="text-decoration:none;">Apply</a>
                                </div>
                            `).join('')}
                        </div>
                        
                        <div style="padding: 0 24px;">
                            ${historyHtml}
                        </div>

                        <div class="digest-footer">
                            This digest was generated based on your preferences.<br>
                            KodNest Job Tracker
                        </div>
                    </div>
                </div>
            `;
        }
    },
    '/proof': {
        render: () => {
            const proof = safeJSONParse('jtProof', {
                lovable: '',
                github: '',
                deployed: '',
                isShipped: false
            });

            // Check Tests
            const testStatus = safeJSONParse('jtTestStatus', {});
            const testChecklist = [
                'test-prefs', 'test-score', 'test-toggle', 'test-save', 'test-apply',
                'test-status-update', 'test-status-filter', 'test-digest-gen', 'test-digest-persist', 'test-console'
            ];
            const testsPassed = testChecklist.filter(id => testStatus[id]).length;
            const allTestsPassed = testsPassed === 10;

            // Determine Badge Status
            let badgeStatus = 'Not Started';
            let badgeClass = 'proof-badge-gray';

            if (proof.isShipped) {
                badgeStatus = 'Shipped 🚀';
                badgeClass = 'proof-badge-green';
            } else if (proof.lovable || proof.github || proof.deployed) {
                badgeStatus = 'In Progress';
                badgeClass = 'proof-badge-blue';
            }

            // Step Summary Data
            const steps = [
                { label: 'Project Setup & Routes', status: 'Completed' },
                { label: 'Dashboard UI & Components', status: 'Completed' },
                { label: 'Preference Engine Logic', status: 'Completed' },
                { label: 'Job Matching Algorithm', status: 'Completed' },
                { label: 'Saved Jobs Feature', status: 'Completed' },
                { label: 'Daily Digest System', status: 'Completed' },
                { label: 'Status Tracking Implementation', status: 'Completed' },
                { label: 'Test Checklist Verification', status: allTestsPassed ? 'Completed' : 'Pending' }
            ];

            return `
                <div class="proof-container" style="max-width: 800px; margin: 40px auto; font-family: var(--font-body);">
                    
                    <div style="text-align: center; margin-bottom: 40px;">
                        <h1 style="margin-bottom: 8px;">Project 1 — Job Notification Tracker</h1>
                        <div class="proof-badge ${badgeClass}" style="margin-top: 16px; display: inline-block; padding: 6px 16px; border-radius: 20px; font-weight: 600; font-size: 14px;">
                            ${badgeStatus}
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px; align-items: start;">
                        
                        <!-- Section A: Step Summary -->
                        <div class="proof-card">
                            <h2 style="font-size: 18px; margin-bottom: 24px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 12px;">Step Completion Summary</h2>
                            <div class="step-list">
                                ${steps.map((step, index) => `
                                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px dashed var(--border-subtle);">
                                        <span style="font-size: 14px; color: var(--text-primary);">${index + 1}. ${step.label}</span>
                                        <span style="font-size: 12px; font-weight: 600; color: ${step.status === 'Completed' ? 'var(--status-success)' : 'var(--status-warning)'};">
                                            ${step.status}
                                        </span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>

                        <!-- Section B: Artifacts -->
                        <div class="proof-card">
                             <h2 style="font-size: 18px; margin-bottom: 24px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 12px;">Artifact Collection</h2>
                            
                            <div class="form-section">
                                <label class="form-label">Lovable Project Link <span style="color:red">*</span></label>
                                <input type="text" class="form-input" placeholder="https://lovable.dev/..." 
                                    value="${proof.lovable}" oninput="updateProof('lovable', this.value)">
                            </div>

                            <div class="form-section">
                                <label class="form-label">GitHub Repository Link <span style="color:red">*</span></label>
                                <input type="text" class="form-input" placeholder="https://github.com/..." 
                                    value="${proof.github}" oninput="updateProof('github', this.value)">
                            </div>

                            <div class="form-section">
                                <label class="form-label">Deployed URL <span style="color:red">*</span></label>
                                <input type="text" class="form-input" placeholder="https://..." 
                                    value="${proof.deployed}" oninput="updateProof('deployed', this.value)">
                            </div>

                            ${!allTestsPassed ? `
                                <div style="background: #FFF3E0; color: #E65100; padding: 12px; border-radius: 6px; font-size: 13px; margin-bottom: 24px; border: 1px solid #FFE0B2;">
                                    ⚠️ Complete <a href="#/jt/07-test">Test Checklist</a> to ship.
                                </div>
                            ` : ''}

                            <div style="margin-top: 32px;">
                                ${proof.isShipped ? `
                                    <button onclick="copyFinalSubmission()" class="btn btn-primary" style="width: 100%; border-radius: 6px;">
                                        📋 Copy Final Submission
                                    </button>
                                    <div style="text-align: center; font-size: 13px; color: var(--text-success); margin-top: 12px; font-weight: 500;">
                                        Project 1 Shipped Successfully.
                                    </div>
                                ` : `
                                    <button onclick="shipProject()" class="btn btn-primary" style="width: 100%; border-radius: 6px;" 
                                        ${allTestsPassed ? '' : 'disabled'}>
                                        Ship Project 🚀
                                    </button>
                                `}
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }
    },

    '/jt/07-test': {
        render: () => {
            const checklist = [
                { id: 'test-prefs', label: 'Preferences persist after refresh', tip: 'Change prefs, reload page, verify Settings.' },
                { id: 'test-score', label: 'Match score calculates correctly', tip: 'Check if job score matches your keywords.' },
                { id: 'test-toggle', label: '"Show only matches" toggle works', tip: 'Toggle on/off, verify non-matches hide.' },
                { id: 'test-save', label: 'Save job persists after refresh', tip: 'Save a job, reload, check Saved tab.' },
                { id: 'test-apply', label: 'Apply opens in new tab', tip: 'Click Apply, ensure new tab opens.' },
                { id: 'test-status-update', label: 'Status update persists after refresh', tip: 'Change status, reload, verify.' },
                { id: 'test-status-filter', label: 'Status filter works correctly', tip: 'Filter by "Applied", verify list.' },
                { id: 'test-digest-gen', label: 'Digest generates top 10 by score', tip: 'Check Digest tab for top matches.' },
                { id: 'test-digest-persist', label: 'Digest persists for the day', tip: 'Reload, ensure Digest is same.' },
                { id: 'test-console', label: 'No console errors on main pages', tip: 'F12 > Console. Check for red text.' }
            ];

            const status = safeJSONParse('jtTestStatus', {});
            const passedCount = checklist.filter(item => status[item.id]).length;
            const total = checklist.length;
            const isComplete = passedCount === total;

            return `
                <div class="test-container" style="max-width: 600px; margin: 40px auto; font-family: var(--font-body);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 24px;">
                        <h1 style="margin:0;">Test Checklist</h1>
                        <button class="btn btn-secondary btn-sm" onclick="resetTestStatus()">Reset Status</button>
                    </div>

                    <div style="background: white; border: 1px solid var(--border-subtle); border-radius: 8px; overflow: hidden; margin-bottom: 32px;">
                        <div style="padding: 24px; border-bottom: 1px solid var(--border-subtle); background: ${isComplete ? '#E8F5E9' : '#FAFAFA'};">
                            <h2 style="margin:0; font-size: 18px; color: ${isComplete ? 'var(--status-success)' : 'var(--text-primary)'};">
                                Tests Passed: ${passedCount} / ${total}
                            </h2>
                            ${!isComplete ? '<p style="margin: 8px 0 0; color: #C62828; font-size: 14px;">⚠️ Resolve all issues before shipping.</p>' : '<p style="margin: 8px 0 0; color: var(--status-success); font-weight:500;">✅ All systems go. Ready to ship.</p>'}
                        </div>
                        
                        <div class="test-list">
                            ${checklist.map(item => `
                                <div class="test-item" onclick="toggleTestItem('${item.id}')" style="padding: 16px 24px; border-bottom: 1px solid var(--border-subtle); cursor: pointer; display: flex; align-items: flex-start; gap: 12px; transition: background 0.1s;">
                                    <div style="width: 20px; height: 20px; border: 2px solid ${status[item.id] ? 'var(--accent-primary)' : '#ccc'}; border-radius: 4px; display: flex; align-items: center; justify-content: center; background: ${status[item.id] ? 'var(--accent-primary)' : 'white'}; margin-top: 2px; flex-shrink: 0;">
                                        ${status[item.id] ? '<span style="color:white; font-size:14px; font-weight:bold;">✓</span>' : ''}
                                    </div>
                                    <div>
                                        <div style="${status[item.id] ? 'text-decoration: line-through; color: var(--text-secondary);' : 'color: var(--text-primary);'} font-weight: 500;">${item.label}</div>
                                        <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">${item.tip}</div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <div style="text-align: right;">
                        <button onclick="navigateTo('/jt/08-ship')" class="btn btn-primary" ${isComplete ? '' : 'disabled style="opacity: 0.5; cursor: not-allowed;"'} title="${isComplete ? 'Go to Ship Page' : 'Complete all tests to unlock'}">
                            Proceed to Ship →
                        </button>
                    </div>
                </div>
            `;
        }
    },
    '/jt/08-ship': {
        render: () => {
            const checklist = [
                'test-prefs', 'test-score', 'test-toggle', 'test-save', 'test-apply',
                'test-status-update', 'test-status-filter', 'test-digest-gen', 'test-digest-persist', 'test-console'
            ];
            const status = safeJSONParse('jtTestStatus', {});
            const passedCount = checklist.filter(id => status[id]).length;

            if (passedCount < 10) {
                return `
                    <div style="max-width: 500px; margin: 80px auto; text-align: center;">
                        <div style="font-size: 48px; margin-bottom: 24px;">🔒</div>
                        <h1>Locked</h1>
                        <p style="color: var(--text-secondary); margin-bottom: 32px;">You must complete the test checklist before shipping.</p>
                        <button onclick="navigateTo('/jt/07-test')" class="btn btn-primary">Go to Checklist</button>
                    </div>
                `;
            }

            return `
                <div class="ship-container" style="max-width: 600px; margin: 40px auto; text-align: center;">
                     <div style="font-size: 64px; margin-bottom: 24px;">🚀</div>
                    <h1>Ready to Ship!</h1>
                    <p style="color: var(--text-secondary); margin-bottom: 32px;">All systems verified. You are ready to deploy.</p>
                    <div style="padding: 24px; background: #E8F5E9; border-radius: 8px; color: #2E7D32;">
                        <strong>Deployment Status:</strong> GREEN
                    </div>
                </div>
            `;
        }
    }
};

// Test Helpers
window.toggleTestItem = function (id) {
    let status = safeJSONParse('jtTestStatus', {});
    status[id] = !status[id];
    localStorage.setItem('jtTestStatus', JSON.stringify(status));
    renderRoute();
}

window.resetTestStatus = function () {
    if (confirm('Reset all test progress?')) {
        localStorage.removeItem('jtTestStatus');
        renderRoute();
    }
}

// Digest Helpers
window.generateDigest = function (key) {
    if (!jobs) return;

    // 1. Calculate scores for all jobs based on current prefs
    const scoredJobs = jobs.map(j => ({ ...j, score: calculateMatchScore(j) }));

    // 2. Filter > 0 to have meaningful matches
    const meaningful = scoredJobs.filter(j => j.score > 0);

    // 3. Sort: Match Score Desc, then Posted Date Asc (Fresher first)
    meaningful.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.postedDaysAgo - b.postedDaysAgo;
    });

    // 4. Take top 10
    const top10 = meaningful.slice(0, 10);

    const digest = {
        date: new Date().toISOString(),
        jobs: top10
    };

    localStorage.setItem(key, JSON.stringify(digest));
    renderRoute();
};

window.getScoreColor = function (score) {
    if (score >= 80) return 'var(--status-success)';
    if (score >= 60) return 'var(--status-warning)';
    return 'var(--text-secondary)';
};

window.copyDigest = function () {
    const today = new Date().toISOString().split('T')[0];
    const data = safeJSONParse(`jobTrackerDigest_${today}`, null);
    if (!data) return;

    let text = `Job Digest - ${new Date().toLocaleDateString()}\n\n`;
    data.jobs.forEach(j => {
        text += `${j.title} at ${j.company}\n`;
        text += `Location: ${j.location} | Exp: ${j.experience}\n`;
        text += `Match: ${j.score}%\n`;
        text += `Apply: ${j.applyUrl}\n\n`;
    });

    navigator.clipboard.writeText(text).then(() => alert('Digest copied to clipboard!'));
};

window.emailDigest = function () {
    const today = new Date().toISOString().split('T')[0];
    const data = safeJSONParse(`jobTrackerDigest_${today}`, null);
    if (!data) return;

    let body = `Here is my 9AM Job Digest for ${new Date().toLocaleDateString()}:\n\n`;
    data.jobs.forEach(j => {
        body += `${j.title} at ${j.company} (${j.score}% Match)\n`;
        body += `${j.applyUrl}\n\n`;
    });

    const subject = encodeURIComponent("My 9AM Job Digest");
    const mailtoLink = `mailto:?subject=${subject}&body=${encodeURIComponent(body)}`;
    window.location.href = mailtoLink;
};

function navigateTo(url) {
    if (!url.startsWith('#')) url = '#' + url;
    window.location.hash = url;
}

function renderRoute() {
    let hash = window.location.hash || '#/';
    let path = hash.substring(1);
    if (path === '' || path === '/') path = '/';

    let route = routes[path];
    if (!route) {
        if (path === 'dashboard') route = routes['/dashboard'];
        else route = routes['/'];
    }

    const appContent = document.getElementById('app-content');
    if (route && route.render) {
        appContent.innerHTML = route.render();
        if (route.afterRender) route.afterRender();
    } else {
        appContent.innerHTML = '<div style="text-align:center; padding: 50px;"><h1>404 Not Found</h1></div>';
    }

    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.remove('active');
        if (link.getAttribute('href') === hash) link.classList.add('active');
    });

    const navLinks = document.querySelector('.nav-links');
    if (navLinks && navLinks.classList.contains('open')) navLinks.classList.remove('open');
}

window.addEventListener('hashchange', renderRoute);

// Global Error Handler
window.onerror = function (msg, url, line) {
    console.error('Global Error:', msg, url, line);
    const app = document.getElementById('app-content');
    if (app) app.innerHTML += `<div style="color:red; padding:20px; text-align:center;">JSError: ${msg}</div>`;
};

// Proof Helpers
window.updateProof = function (field, value) {
    let proof = safeJSONParse('jtProof', { lovable: '', github: '', deployed: '', isShipped: false });
    proof[field] = value.trim();
    localStorage.setItem('jtProof', JSON.stringify(proof));

    // Update badge live if switching from empty to having data (In Progress)
    if (!proof.isShipped) {
        // Badge update logic
    }
};

window.shipProject = function () {
    let proof = safeJSONParse('jtProof', { lovable: '', github: '', deployed: '', isShipped: false });

    // Validate URLs
    if (!proof.lovable.startsWith('http') || !proof.github.startsWith('http') || !proof.deployed.startsWith('http')) {
        alert('Please enter valid URLs (starting with http/https) for all 3 fields.');
        return;
    }

    // Validate Tests
    const testStatus = safeJSONParse('jtTestStatus', {});
    const passedCount = Object.values(testStatus).filter(v => v).length;
    if (passedCount < 10) {
        alert('You must pass all 10 tests before shipping!');
        return;
    }

    if (confirm('Confirm you are ready to ship? This will lock your submission status.')) {
        proof.isShipped = true;
        localStorage.setItem('jtProof', JSON.stringify(proof));
        showToast('🚀 Project Shipped Successfully!');
        renderRoute();
    }
};

window.copyFinalSubmission = function () {
    let proof = safeJSONParse('jtProof', {});
    const text = `
Feature Implementation: Job Notification Tracker
-----------------------------------------------
Status: Shipped 🚀

Artifacts:
- Lovable Project: ${proof.lovable}
- GitHub Repo: ${proof.github}
- Deployed Site: ${proof.deployed}

Verification:
- All 10/10 Test Checklist items passed.
- Core features (Preferences, Digest, Status Tracking) active.
`.trim();

    navigator.clipboard.writeText(text).then(() => {
        showToast('Final submission copied to clipboard!');
    });
};

document.addEventListener('DOMContentLoaded', () => {
    const menuBtn = document.querySelector('.mobile-menu-btn');
    const navLinks = document.querySelector('.nav-links');
    if (menuBtn) {
        menuBtn.addEventListener('click', () => navLinks.classList.toggle('open'));
    }
    renderRoute();
});
