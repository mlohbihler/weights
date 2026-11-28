# Overview

A PWA that uses IndexedDB, HTML, Typescript, and CSS to present an application that keeps track of various gym activities, in particular weight training and cardio workouts. It should be hosted at GitHub Pages as a part of what is already hosted there, and once loaded should work offline, only contacting the server to find updates.

The app will maintain a log of workouts. Each workout has a date and a set of exercises. Each exercise has a name, type (weights or cardio) and a set of "set", consisting of a list of rep counts and weights. Weights can be in pounds or kilograms, which is selected for the exercise. For example, an exercise might look like this:

- name: Chest press
- type: weights
- metric: kg
- sets
  1. 12 at 120
  2. 8 at 120, 4 at 110
  3. 7 at 110, 3 at 100
  4. 11 at 100

- name: step machine
- type: cardio
- metric: level
- intervals
  - 1:30 at 10
  - 2:30 at 11
  - 1:00 at 12

For names the interface should provide a combo box of previously used names while allowing new names to be entered. Data should be saved as it is entered (but not if incomplete) and not require an explicit save. Deletion is also required.

Interface should be simple but attractive.
