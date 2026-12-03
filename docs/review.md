# Development workflow

The [module assignments and reviewers](../README.md#team-roles-and-responsibilities) show who is assigned to each workstream. Each branch introduces one task. The pull request records its review on the new repository.

A dependent pull request starts against its prerequisite branch. After the prerequisite lands, retarget it to `main` and merge after approval and a successful verification run. Keep merge commits to preserve the task commits.
